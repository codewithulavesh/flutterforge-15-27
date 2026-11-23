import { createHash, randomBytes, randomUUID, scrypt, timingSafeEqual } from 'node:crypto';
import { promisify } from 'node:util';
import { z } from 'zod';
import type { Database } from '../storage/database.js';
import { ConflictError, ForbiddenError, NotFoundError, UnauthorizedError, ValidationError } from '../kernel/errors.js';

const derive = promisify(scrypt);
const email = z.string().trim().email().max(254).toLowerCase();
const password = z.string().min(10).max(128);
const signup = z.object({name:z.string().trim().min(1).max(90), email, password}).strict();
const login = z.object({email,password:z.string().min(1).max(128)}).strict();
const service = z.object({name:z.string().trim().min(1).max(100), description:z.string().trim().max(1200), durationMinutes:z.number().int().min(5).max(720), priceCents:z.number().int().min(0).max(100000000)});
const slot = z.object({serviceId:z.string().uuid(), startsAt:z.string().datetime({offset:true})}).strict();
const choice = z.object({slotId:z.string().uuid()}).strict();
export const appIdPattern = /^[A-Za-z0-9][A-Za-z0-9_-]{0,95}$/;

type User = { id:string; name:string; email:string; role:'customer'|'admin' };
const userFields = 'u.id,u.name,u.email,u.role';
const serviceFields = 'id,name,description,duration_minutes AS durationMinutes,price_cents AS priceCents,active';
const bookingSelect = `SELECT b.id,b.slot_id AS slotId,s.id AS serviceId,b.service_name AS serviceName,
  t.starts_at AS startsAt,t.ends_at AS endsAt,b.status,u.name AS customerName,u.email AS customerEmail,
  b.price_cents AS priceCents FROM booking_reservations b JOIN booking_slots t ON b.slot_id=t.id
  JOIN booking_services s ON s.id=t.service_id JOIN booking_users u ON u.id=b.customer_id WHERE s.app=?`;
function parse<T extends z.ZodTypeAny>(schema:T, data:unknown): z.infer<T> {
  const result=schema.safeParse(data);
  if(!result.success) throw new ValidationError(result.error.issues.map(i=>i.path.join('.')+' '+i.message).join(', '));
  return result.data;
}
export async function hashBookingPassword(value:string, salt=randomBytes(16).toString('hex')) {
  const key = await derive(value,salt,64) as Buffer;
  return salt+':'+key.toString('hex');
}
const digest = (value:string)=>createHash('sha256').update(value).digest('hex');
export class BookingStore {
  constructor(readonly db:Database, readonly app:string, private readonly now=Date.now) {}
  async ensureApp() {
    if(!appIdPattern.test(this.app) || !await this.db.get('SELECT id FROM booking_apps WHERE id=?',this.app)) throw new NotFoundError('Booking app');
  }
  async createUser(input:unknown, role:User['role']='customer') {
    const {name,email,password}=parse(signup,input);
    const id=randomUUID();
    const result=await this.db.run('INSERT INTO booking_users (id,app,name,email,password_hash,role) VALUES (?,?,?,?,?,?) ON CONFLICT(app,email) DO NOTHING',id,this.app,name,email,await hashBookingPassword(password),role);
    if(!result.changes) throw new ConflictError('That email is already registered.');
    return {id,name,email,role};
  }
  async authenticate(input:unknown):Promise<User> {
    const parsed=parse(login,input);
    const row=await this.db.get<User & {password_hash:string}>('SELECT '+userFields+',u.password_hash FROM booking_users u WHERE u.app=? AND u.email=?',this.app,parsed.email);
    const [salt,expected]=row?.password_hash.split(':') ?? ['04'.repeat(16),'00'.repeat(64)];
    const key=await derive(parsed.password,salt,64) as Buffer;
    if(!timingSafeEqual(key,Buffer.from(expected,'hex')) || !row) throw new UnauthorizedError('Invalid email or password.');
    return {id:row.id,name:row.name,email:row.email,role:row.role};
  }
  async session(user:User) {
    const token=randomBytes(32).toString('base64url');
    await this.db.run('DELETE FROM booking_sessions WHERE expires_at<=?',this.now());
    await this.db.run('INSERT INTO booking_sessions (digest,user_id,expires_at) VALUES (?,?,?)',digest(token),user.id,this.now()+7*86400000);
    return {token,user};
  }
  async current(token:string):Promise<User> {
    if(!/^[\w-]{43}$/.test(token)) throw new UnauthorizedError();
    const user=await this.db.get<User>('SELECT '+userFields+' FROM booking_users u JOIN booking_sessions sess ON sess.user_id=u.id WHERE u.app=? AND sess.digest=? AND sess.expires_at>?',this.app,digest(token),this.now());
    if(!user) throw new UnauthorizedError('Session expired or invalid.');
    return user;
  }
  async logout(token:string) {await this.current(token);await this.db.run('DELETE FROM booking_sessions WHERE digest=?',digest(token));}
  requireAdmin(user:User) {if(user.role!=='admin') throw new ForbiddenError('Administrator access required.');}
  async services(includeInactive=false) {
    const rows=await this.db.all<{active:number}>('SELECT '+serviceFields+' FROM booking_services WHERE app=?'+(includeInactive?'':' AND active=1')+' ORDER BY name',this.app);
    return rows.map(row=>({...row,active:Boolean(row.active)}));
  }
  async saveService(user:User, input:unknown, id?:string) {
    this.requireAdmin(user);
    const parsed=parse(service.extend({active:id?z.boolean():z.boolean().optional()}).strict(),input);
    const values=[parsed.name,parsed.description,parsed.durationMinutes,parsed.priceCents,parsed.active===false?0:1];
    if(id) {
      const result=await this.db.run('UPDATE booking_services SET name=?,description=?,duration_minutes=?,price_cents=?,active=? WHERE id=? AND app=?',...values,id,this.app);
      if(!result.changes) throw new NotFoundError('Service');
    } else {
      id=randomUUID();
      await this.db.run('INSERT INTO booking_services (name,description,duration_minutes,price_cents,active,id,app) VALUES (?,?,?,?,?,?,?)',...values,id,this.app);
    }
    return {id,...parsed,active:parsed.active!==false};
  }
  async slots(serviceId:string) {
    return this.db.all('SELECT t.id,t.service_id AS serviceId,t.starts_at AS startsAt,t.ends_at AS endsAt FROM booking_slots t JOIN booking_services s ON s.id=t.service_id WHERE s.app=? AND s.id=? AND s.active=1 AND t.starts_at>? AND NOT EXISTS(SELECT 1 FROM booking_reservations b WHERE b.slot_id=t.id AND b.status=\'confirmed\') ORDER BY t.starts_at LIMIT 500',this.app,serviceId,new Date(this.now()).toISOString());
  }
  async addSlot(user:User, input:unknown) {
    this.requireAdmin(user);
    const {serviceId,startsAt}=parse(slot,input);
    const start=Date.parse(startsAt);
    if(start<=this.now()) throw new ValidationError('Choose a future appointment time.');
    const row=await this.db.get<{duration:number}>('SELECT duration_minutes AS duration FROM booking_services WHERE id=? AND app=? AND active=1',serviceId,this.app);
    if(!row) throw new NotFoundError('Active service');
    const id=randomUUID(), from=new Date(start).toISOString(), to=new Date(start+row.duration*60000).toISOString();
    const result=await this.db.run('INSERT INTO booking_slots (id,service_id,starts_at,ends_at) SELECT ?,?,?,? WHERE NOT EXISTS(SELECT 1 FROM booking_slots WHERE service_id=? AND starts_at<? AND ends_at>?) ON CONFLICT(service_id,starts_at) DO NOTHING',id,serviceId,from,to,serviceId,to,from);
    if(!result.changes) throw new ConflictError('This service already has a slot at that time.');
    return {id,serviceId,startsAt:from,endsAt:to};
  }
  async bookings(user:User, all=false) {
    if(all) this.requireAdmin(user);
    return this.db.all(bookingSelect+(all?'':' AND b.customer_id=?')+' ORDER BY t.starts_at DESC',this.app,...(all?[]:[user.id]));
  }
  private async booking(id:string,user:User) {
    const row=await this.db.get(bookingSelect+' AND b.id=?'+(user.role==='admin'?'':' AND b.customer_id=?'),this.app,id,...(user.role==='admin'?[]:[user.id]));
    if(!row) throw new NotFoundError('Booking');
    return row;
  }
  async book(user:User,input:unknown) {
    const {slotId}=parse(choice,input);
    const id=randomUUID(), at=new Date(this.now()).toISOString();
    const result=await this.db.run(`INSERT INTO booking_reservations (id,slot_id,customer_id,status,price_cents,service_name,created_at)
      SELECT ?,t.id,?,'confirmed',s.price_cents,s.name,? FROM booking_slots t JOIN booking_services s ON s.id=t.service_id
      WHERE t.id=? AND t.starts_at>? AND s.active=1 AND s.app=? ON CONFLICT DO NOTHING`,id,user.id,at,slotId,at,this.app);
    if(!result.changes) throw new ConflictError('This slot is no longer available.');
    return this.booking(id,user);
  }
  async changeBooking(user:User,id:string,action:'cancel'|'reschedule',input:unknown) {
    const old=await this.booking(id,user);
    if(old.status!=='confirmed' || Date.parse(String(old.startsAt))<=this.now()) throw new ConflictError('Only upcoming confirmed bookings can change.');
    const now=new Date(this.now()).toISOString();
    const condition=" WHERE id=? AND status='confirmed' AND slot_id=? AND EXISTS(SELECT 1 FROM booking_slots WHERE id=booking_reservations.slot_id AND starts_at>?)";
    let result;
    if(action==='cancel') result=await this.db.run("UPDATE booking_reservations SET status='cancelled'"+condition,id,old.slotId,now);
    else {
      const {slotId}=parse(choice,input);
      result=await this.db.run(`UPDATE booking_reservations SET slot_id=?`+condition+` AND EXISTS(SELECT 1 FROM booking_slots t JOIN booking_services s ON s.id=t.service_id WHERE t.id=? AND t.service_id=? AND t.starts_at>? AND s.active=1)
        AND NOT EXISTS(SELECT 1 FROM booking_reservations b WHERE b.slot_id=? AND b.status='confirmed' AND b.id<>?)`,slotId,id,old.slotId,now,slotId,old.serviceId,now,slotId,id);
    }
    if(!result.changes) throw new ConflictError('Booking or availability changed. Refresh and try again.');
    return this.booking(id,user);
  }
}
