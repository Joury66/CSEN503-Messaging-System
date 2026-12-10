function attachAuth(app, db, delivery) {
  const attempts = new Map();
  function limit(req,res,next) {
    const now=Date.now(), key=req.ip;
    for (const [ip,v] of attempts) if(v.until<=now) attempts.delete(ip);
    const v=attempts.get(key)||{count:0,until:now+60000};
    if (++v.count>30) return res.status(429).json({code:'TRY_LATER'});
    attempts.set(key,v); next();
  }
  function identify(req) { return db.identify(req.get('Authorization')?.match(/^Bearer (\S+)$/)?.[1]); }
  function requireUser(req,res,next) {
    req.userId=identify(req);
    if (!req.userId) return res.status(401).json({type:'error',code:'AUTH_REQUIRED'});
    res.set('Cache-Control','no-store'); next();
  }
  app.post('/api/register',limit,(req,res)=>{
    const {userId,password}=req.body||{};
    if (!db.register(userId,password)) return res.status(400).json({code:'INVALID_OR_TAKEN_USERNAME'});
    res.status(201).json({userId});
  });
  app.post('/api/login',limit,(req,res)=>{
    const {userId,password}=req.body||{};
    const token=db.login(userId,password);
    if (!token) return res.status(401).json({code:'INVALID_CREDENTIALS'});
    res.set('Cache-Control','no-store').json({userId,token});
  });
  app.get('/api/users',requireUser,(req,res)=>res.json({users:db.users().filter(id=>id!==req.userId)}));
  app.get('/api/history',requireUser,(req,res)=>res.json({messages:delivery.getMessagesAfter(req.userId,0)}));
  app.post('/api/groups',requireUser,(req,res)=>{
    const group=db.createGroup(req.userId,req.body?.name,req.body?.members);
    if(!group) return res.status(400).json({code:'INVALID_GROUP'});
    res.status(201).json(group);
  });
  app.get('/api/groups',requireUser,(req,res)=>res.json({groups:db.groups(req.userId)}));
  app.get('/api/groups/:id/members',requireUser,(req,res)=>{
    const id=Number(req.params.id);
    if(!db.isMember(id,req.userId)) return res.status(403).json({code:'GROUP_FORBIDDEN'});
    res.json({members:db.members(id)});
  });
  app.use(['/api/messages','/api/poll'],requireUser);
  return { identifyToken: db.identify };
}
module.exports={attachAuth};
