const { DatabaseSync } = require('node:sqlite');
const { randomBytes, scryptSync, timingSafeEqual, createHash } = require('node:crypto');
const { validUser } = require('./delivery');
function openDatabase(filename) {
  const db = new DatabaseSync(filename);
  db.exec(`PRAGMA foreign_keys=ON; PRAGMA journal_mode=WAL;
    CREATE TABLE IF NOT EXISTS users (id TEXT PRIMARY KEY, salt TEXT NOT NULL, password_hash TEXT NOT NULL);
    CREATE TABLE IF NOT EXISTS sessions (token_hash TEXT PRIMARY KEY, user_id TEXT NOT NULL REFERENCES users(id), expires INTEGER NOT NULL);
    CREATE TABLE IF NOT EXISTS chat_groups (id INTEGER PRIMARY KEY AUTOINCREMENT, name TEXT NOT NULL, owner TEXT NOT NULL REFERENCES users(id));
    CREATE TABLE IF NOT EXISTS group_members (group_id INTEGER NOT NULL REFERENCES chat_groups(id), user_id TEXT NOT NULL REFERENCES users(id), PRIMARY KEY(group_id,user_id));
    CREATE TABLE IF NOT EXISTS messages (sequence INTEGER PRIMARY KEY AUTOINCREMENT, sender TEXT NOT NULL REFERENCES users(id), recipient TEXT REFERENCES users(id), group_id INTEGER REFERENCES chat_groups(id), id TEXT NOT NULL, body TEXT NOT NULL, timestamp INTEGER NOT NULL, UNIQUE(sender,id), CHECK ((recipient IS NULL) != (group_id IS NULL)));
    CREATE INDEX IF NOT EXISTS messages_sender ON messages(sender,sequence);
    CREATE INDEX IF NOT EXISTS messages_recipient ON messages(recipient,sequence);`);
  const hashToken = token => createHash('sha256').update(token).digest('hex');
  function register(id, password) {
    if (!validUser(id) || typeof password !== 'string' || password.length < 8 || password.length > 128) return false;
    const salt = randomBytes(16).toString('hex');
    const hash = scryptSync(password, salt, 64).toString('hex');
    return db.prepare('INSERT OR IGNORE INTO users VALUES (?,?,?)').run(id,salt,hash).changes === 1;
  }
  function login(id,password) {
    if (!validUser(id) || typeof password !== 'string' || password.length > 128) return null;
    const user = db.prepare('SELECT * FROM users WHERE id=?').get(id);
    const actual = scryptSync(password, user?.salt || 'dummy-salt',64);
    if (!user || !timingSafeEqual(actual,Buffer.from(user.password_hash,'hex'))) return null;
    const token = randomBytes(32).toString('hex');
    db.prepare('DELETE FROM sessions WHERE expires<=?').run(Date.now());
    db.prepare('INSERT INTO sessions VALUES (?,?,?)').run(hashToken(token),id,Date.now()+86400000);
    return token;
  }
  function identify(token) {
    if (typeof token !== 'string' || !/^[a-f0-9]{64}$/.test(token)) return null;
    return db.prepare('SELECT user_id FROM sessions WHERE token_hash=? AND expires>?').get(hashToken(token),Date.now())?.user_id || null;
  }
  function exists(id) { return !!db.prepare('SELECT 1 FROM users WHERE id=?').get(id); }
  const fields = "sequence, sender AS 'from', recipient AS 'to', id, body, timestamp, group_id AS groupId, CASE WHEN group_id IS NULL THEN 'private.message' ELSE 'group.message' END AS type";
  function find(from,id) { return db.prepare(`SELECT ${fields} FROM messages WHERE sender=? AND id=?`).get(from,id); }
  function insert(from,m) {
    const result = db.prepare('INSERT INTO messages(sender,recipient,group_id,id,body,timestamp) VALUES (?,?,?,?,?,?)').run(from,m.type==='group.send'?null:m.to,m.type==='group.send'?m.groupId:null,m.id,m.body,Date.now());
    return db.prepare(`SELECT ${fields} FROM messages WHERE sequence=?`).get(result.lastInsertRowid);
  }
  function history(user,after=0) { return db.prepare(`SELECT ${fields} FROM messages WHERE sequence>? AND (sender=? OR recipient=? OR group_id IN (SELECT group_id FROM group_members WHERE user_id=?)) ORDER BY sequence`).all(after,user,user,user); }
  function members(id) { return db.prepare('SELECT user_id FROM group_members WHERE group_id=? ORDER BY user_id').all(id).map(r=>r.user_id); }
  function isMember(id,user) { return !!db.prepare('SELECT 1 FROM group_members WHERE group_id=? AND user_id=?').get(id,user); }
  function createGroup(owner,name,ids) {
    if(typeof name!=='string' || !name.trim() || name.trim().length>80 || !Array.isArray(ids) || ids.length>50 || ids.some(id=>!validUser(id)||!exists(id))) return null;
    const users=[...new Set([owner,...ids])];
    if(users.length<2) return null;
    db.exec('BEGIN');
    try {
      const groupId=Number(db.prepare('INSERT INTO chat_groups(name,owner) VALUES (?,?)').run(name.trim(),owner).lastInsertRowid);
      for(const user of users) db.prepare('INSERT INTO group_members VALUES (?,?)').run(groupId,user);
      db.exec('COMMIT'); return {groupId,name:name.trim(),members:members(groupId)};
    } catch(e) { db.exec('ROLLBACK'); throw e; }
  }
  function groups(user) { return db.prepare('SELECT g.id AS groupId,g.name FROM chat_groups g JOIN group_members m ON g.id=m.group_id WHERE m.user_id=? ORDER BY g.id').all(user).map(g=>({...g,members:members(g.groupId)})); }
  return { register,login,identify,exists,find,insert,history,createGroup,groups,members,isMember, users:()=>db.prepare('SELECT id FROM users ORDER BY id').all().map(r=>r.id), close:()=>db.close() };
}
module.exports={openDatabase};
