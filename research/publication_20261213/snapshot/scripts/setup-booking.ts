import '../server/env.js';
import { randomBytes } from 'node:crypto';
import { promises as fs } from 'node:fs';
import path from 'node:path';
import { loadPlatformConfig } from '../server/platform/kernel/config.js';
import { Database } from '../server/platform/storage/database.js';
import { PLATFORM_MIGRATIONS } from '../server/platform/storage/schema.js';
import { BookingStore, appIdPattern } from '../server/platform/booking/store.js';

const projectId=process.argv[2];
if(!projectId || !appIdPattern.test(projectId)) throw new Error('Pass a booking project ID.');
const config=loadPlatformConfig();
const dir=path.join(config.dataDir,'booking');
const credentialsPath=path.join(dir,projectId+'-admin.json');
await fs.mkdir(dir,{recursive:true,mode:0o700});
const db=await Database.open({file:config.dbPath});
try {
  await db.migrate(PLATFORM_MIGRATIONS);
  await db.run('INSERT INTO booking_apps (id) VALUES (?) ON CONFLICT(id) DO NOTHING',projectId);
  const store=new BookingStore(db,projectId);
  const email='local-admin@booking.local';
  const exists=await db.get<{role:string}>('SELECT role FROM booking_users WHERE app=? AND email=?',projectId,email);
  if(exists && exists.role!=='admin') throw new Error('The admin email is already registered as a customer.');
  let password:string;
  try {password=JSON.parse(await fs.readFile(credentialsPath,'utf8')).password;}
  catch(error) {
    if((error as NodeJS.ErrnoException).code!=='ENOENT' || exists) throw new Error('Existing admin credentials could not be loaded. No password was reset.');
    password=randomBytes(30).toString('base64url');
    await fs.writeFile(credentialsPath,JSON.stringify({email,password},null,2)+'\n',{mode:0o600,flag:'wx'});
  }
  const admin=exists?await store.authenticate({email,password}):await store.createUser({name:'Studio administrator',email,password},'admin');
  const catalog=[
    ['Design consultation','Discuss your project with a designer and map out the next steps.',60,12000],
    ['Brand strategy','Define your brand direction, audience, and visual priorities.',45,9000],
    ['Product review','Review your product experience and get actionable feedback.',30,6500],
  ] as const;
  for(const [name,description,durationMinutes,priceCents] of catalog) {
    const svc=await db.get<{id:string}>('SELECT id FROM booking_services WHERE name=? AND app=?',name,projectId) ?? await store.saveService(admin,{name,description,durationMinutes,priceCents});
    for(let day=1;day<=7;day++) for(const hour of [10,13,16]) {
      const date=new Date();date.setDate(date.getDate()+day);date.setHours(hour,0,0,0);
      const startsAt=date.toISOString();
      const found=await db.get('SELECT id FROM booking_slots WHERE service_id=? AND starts_at=?',svc.id,startsAt);
      if(!found) await store.addSlot(admin,{serviceId:svc.id,startsAt});
    }
  }
  console.log('Booking app ready. Private admin login file: '+credentialsPath);
} finally {db.close();}
