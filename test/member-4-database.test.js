const test=require('node:test');
const assert=require('node:assert/strict');
const fs=require('node:fs');
const os=require('node:os');
const path=require('node:path');
const {openDatabase}=require('../server/database');
const {createDeliveryService}=require('../server/delivery');
const {createMetrics}=require('../server/metrics');
test('registration, hashed login, identity and restart',()=>{
  const dir=fs.mkdtempSync(path.join(os.tmpdir(),'chat-')); const file=path.join(dir,'test.sqlite');
  let db=openDatabase(file);
  try {
    assert.equal(db.register('alice','password1'),true);
    assert.equal(db.register('alice','password2'),false);
    assert.equal(db.register('bob','password2'),true);
    assert.equal(db.register('carol','password3'),true);
    assert.equal(db.login('alice','wrong'),null);
    const token=db.login('alice','password1'); assert.equal(db.identify(token),'alice');
    assert.equal(db.identify('fake'),null);
    const metrics=createMetrics(), service=createDeliveryService(metrics,null,db);
    const msg={type:'private.send',id:'a',to:'bob',body:'مرحبا 🌍'};
    const ack=service.saveMessage('alice',msg); assert.equal(ack.status,'stored');
    assert.deepEqual(service.saveMessage('alice',msg),ack);
    assert.equal(service.saveMessage('alice',{...msg,body:'changed'}).code,'ID_CONFLICT');
    assert.equal(service.saveMessage('alice',{...msg,to:'missing'}).code,'UNKNOWN_USER');
    assert.equal(metrics.snapshot().acceptedMessages,1);
    assert.equal(service.getMessagesAfter('carol').length,0);
    db.close(); db=openDatabase(file);
    assert.equal(db.identify(token),'alice'); assert.equal(db.history('bob')[0].body,msg.body);
    assert.equal(db.history('alice')[0].sequence,ack.sequence);
    assert.equal(db.history('bob',ack.sequence).length,0);
    assert.deepEqual(db.users(),['alice','bob','carol']);
    const next=createDeliveryService(createMetrics(),null,db).saveMessage('bob',{...msg,to:'alice'});
    assert.ok(next.sequence>ack.sequence);
  } finally { db.close(); fs.rmSync(dir,{recursive:true,force:true}); }
});

test('group membership, authorization, duplicates and persistent replay',()=>{
  const dir=fs.mkdtempSync(path.join(os.tmpdir(),'groups-')); const file=path.join(dir,'group.sqlite');
  let db=openDatabase(file);
  try {
    for(const id of ['alice','bob','carol','dave']) assert.equal(db.register(id,'password123'),true);
    assert.equal(db.createGroup('alice','Bad',['missing']),null);
    const group=db.createGroup('alice','Team',['bob','carol','bob']);
    assert.deepEqual(group.members,['alice','bob','carol']);
    assert.deepEqual(db.groups('bob'),[group]); assert.deepEqual(db.groups('dave'),[]);
    const service=createDeliveryService(createMetrics(),null,db);
    const message={type:'group.send',groupId:group.groupId,id:'g1',body:'Hello team'};
    assert.equal(service.saveMessage('dave',message).code,'GROUP_FORBIDDEN');
    const ack=service.saveMessage('alice',message); assert.equal(ack.status,'stored');
    assert.deepEqual(service.saveMessage('alice',message),ack);
    assert.equal(service.saveMessage('alice',{...message,body:'changed'}).code,'ID_CONFLICT');
    assert.equal(service.saveMessage('alice',{type:'private.send',to:'bob',id:'g1',body:'Hello team'}).code,'ID_CONFLICT');
    const event=service.getMessagesAfter('bob')[0]; assert.equal(event.type,'group.message');
    assert.deepEqual(service.recipients(event),group.members);
    assert.equal(service.getMessagesAfter('dave').length,0);
    assert.equal(service.getMessagesAfter('bob',ack.sequence).length,0);
    db.close(); db=openDatabase(file);
    assert.deepEqual(db.history('carol'),[event]); assert.deepEqual(db.groups('alice'),[group]);
    assert.equal(db.history('dave').length,0);
  } finally {db.close();fs.rmSync(dir,{recursive:true,force:true});}
});
