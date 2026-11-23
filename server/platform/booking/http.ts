import type { IncomingMessage, ServerResponse } from 'node:http';
import type { Database } from '../storage/database.js';
import { ForbiddenError, NotFoundError, RateLimitError, statusForError, toErrorBody, ValidationError } from '../kernel/errors.js';
import { BookingStore, appIdPattern } from './store.js';

const loopbackHosts = new Set(['localhost','127.0.0.1','[::1]']);
const loopbackPeers = new Set(['127.0.0.1','::1','::ffff:127.0.0.1']);

// This API is local-only. Dynamic preview ports can call booking routes, but do
// not inherit access to any FlutterForge control-plane endpoint.
export function allowsBookingOrigin(origin:string) {
  try {
    const url = new URL(origin);
    return url.origin === origin && url.protocol === 'http:' && loopbackHosts.has(url.hostname);
  } catch {return false;}
}

async function body(req:IncomingMessage) {
  if (!(req.headers['content-type'] ?? '').toLowerCase().startsWith('application/json')) throw new ValidationError('Send application/json.');
  let size=0;
  const chunks:Buffer[]=[];
  for await(const chunk of req) {
    size+=chunk.length;
    if(size>8192) throw new ValidationError('Booking request exceeds 8 KB.');
    chunks.push(chunk);
  }
  try {return JSON.parse(Buffer.concat(chunks).toString());} catch {throw new ValidationError('Invalid JSON.');}
}
const authRequests=new Map<string,{expires:number;attempts:number}>();
function limitAuthentication(peer:string) {
  const now=Date.now();
  const bucket=authRequests.get(peer);
  if(!bucket || bucket.expires<=now) authRequests.set(peer,{expires:now+60000,attempts:1});
  else if(++bucket.attempts>30) throw new RateLimitError(bucket.expires-now);
}
function json(res:ServerResponse,status:number,value:unknown) {
  res.writeHead(status,{'Content-Type':'application/json; charset=utf-8','Cache-Control':'no-store','X-Content-Type-Options':'nosniff'});
  res.end(JSON.stringify(value));
}
export async function serveBooking(req:IncomingMessage,res:ServerResponse,getDb:()=>Promise<Database>) {
  try {
    const host=req.headers.host ?? '';
    const peer=req.socket.remoteAddress ?? '';
    if(!loopbackPeers.has(peer) || !/^(?:localhost|127\.0\.0\.1|\[::1\])(?::\d{1,5})?$/.test(host)) throw new ForbiddenError('Booking is available only on this computer.');
    const origin=req.headers.origin;
    if(origin) {
      if(!allowsBookingOrigin(origin)) throw new ForbiddenError('Booking preview origin is not allowed.');
      res.setHeader('Access-Control-Allow-Origin',origin);
      res.setHeader('Vary','Origin');
    }
    res.setHeader('Access-Control-Allow-Methods','GET, POST, OPTIONS');
    res.setHeader('Access-Control-Allow-Headers','Content-Type, Authorization');
    if(req.method==='OPTIONS') {res.writeHead(204);res.end();return;}
    const url=new URL(req.url!,'http://localhost');
    const parts=url.pathname.split('/');
    const projectId=parts[3];
    if(parts[1]!=='api' || parts[2]!=='booking' || !appIdPattern.test(projectId ?? '')) throw new NotFoundError('Booking app');
    const operation=parts.slice(4).join('/');
    const route=req.method+' '+operation;
    const store=new BookingStore(await getDb(),projectId);
    await store.ensureApp();
    const token=/^Bearer ([\w-]+)$/.exec(req.headers.authorization ?? '')?.[1] ?? '';
    if(route==='POST signup' || route==='POST login') {
      limitAuthentication(peer);
      const input=await body(req);
      const user=route==='POST signup'?await store.createUser(input):await store.authenticate(input);
      return json(res,route==='POST signup'?201:200,await store.session(user));
    }
    if(route==='GET services') return json(res,200,{services:await store.services()});
    if(route==='GET slots') return json(res,200,{slots:await store.slots(url.searchParams.get('serviceId') ?? '')});
    const user=await store.current(token);
    if(route==='GET me') return json(res,200,{user});
    if(route==='POST logout') {await store.logout(token);return json(res,200,{ok:true});}
    if(route==='GET bookings') return json(res,200,{bookings:await store.bookings(user)});
    if(route==='POST bookings') return json(res,201,{booking:await store.book(user,await body(req))});
    const change=/^bookings\/([\w-]+)\/(cancel|reschedule)$/.exec(operation);
    if(req.method==='POST' && change) return json(res,200,{booking:await store.changeBooking(user,change[1],change[2] as 'cancel'|'reschedule',await body(req))});
    if(operation.startsWith('admin/')) store.requireAdmin(user);
    if(route==='GET admin/bookings') return json(res,200,{bookings:await store.bookings(user,true)});
    if(route==='GET admin/services') return json(res,200,{services:await store.services(true)});
    if(route==='POST admin/services') return json(res,201,{service:await store.saveService(user,await body(req))});
    const edit=/^admin\/services\/([\w-]+)$/.exec(operation);
    if(req.method==='POST' && edit) return json(res,200,{service:await store.saveService(user,await body(req),edit[1])});
    if(route==='POST admin/slots') return json(res,201,{slot:await store.addSlot(user,await body(req))});
    throw new NotFoundError('Booking route');
  } catch(error) {json(res,statusForError(error),toErrorBody(error));}
}
