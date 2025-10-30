require('dotenv').config()
const express = require('express')
const cors = require('cors')
const multer = require('multer')
const fs = require('fs')
const path = require('path')
const bodyParser = require('body-parser')
const jwt = require('jsonwebtoken')
const bcrypt = require('bcrypt')
const { Low, JSONFile } = require('lowdb')
const { nanoid } = require('nanoid')
const Stripe = require('stripe')
const stripe = Stripe(process.env.STRIPE_SECRET_KEY || '')

const app = express()
app.use(cors())

// for webhook we will use raw body; for other routes use json
app.use((req,res,next)=>{ if (req.originalUrl === '/webhook') return next(); bodyParser.json()(req,res,next) })

const SECRET = process.env.JWT_SECRET || 'dev-secret-uaem-portal'
const REFRESH_SECRET = process.env.JWT_REFRESH || 'dev-refresh-secret'

const dbFile = path.join(__dirname, 'db.json')
const adapter = new JSONFile(dbFile)
const db = new Low(adapter)

async function initDB(){ await db.read(); db.data = db.data || { users: [], items: [] }; await db.write() }
initDB()

const uploadDir = path.join(__dirname, 'uploads')
if(!fs.existsSync(uploadDir)) fs.mkdirSync(uploadDir)

const storage = multer.diskStorage({
  destination: function(req,file,cb){ cb(null, uploadDir) },
  filename: function(req,file,cb){ cb(null, Date.now() + '-' + file.originalname) }
})
const upload = multer({ storage })

function authenticate(req,res,next){
  const h = req.headers.authorization
  if(!h) return res.status(401).json({error:'no token'})
  const token = h.split(' ')[1]
  try{
    const payload = jwt.verify(token, SECRET)
    req.user = payload
    next()
  }catch(e){
    return res.status(401).json({error:'invalid token'})
  }
}

function requireAdmin(req,res,next){
  if(!req.user) return res.status(401).json({error:'no user'})
  const u = db.data.users.find(x=>x.id===req.user.id)
  if(!u || u.role !== 'admin') return res.status(403).json({error:'admin required'})
  next()
}

app.post('/auth/register', async (req,res)=>{
  await db.read()
  const { email, password, name } = req.body
  if(!email||!password) return res.status(400).json({error:'missing'})
  const exists = db.data.users.find(u=>u.email===email)
  if(exists) return res.status(400).json({error:'exists'})
  const hash = await bcrypt.hash(password, 10)
  const user = { id: nanoid(), email, passwordHash: hash, name, role: 'user', createdAt: new Date().toISOString() }
  db.data.users.push(user); await db.write()
  const token = jwt.sign({ id: user.id, email: user.email }, SECRET, { expiresIn: '1h' })
  const refresh = jwt.sign({ id: user.id }, REFRESH_SECRET, { expiresIn: '30d' })
  res.json({ token, refresh })
})

app.post('/auth/login', async (req,res)=>{
  await db.read()
  const { email, password } = req.body
  const user = db.data.users.find(u=>u.email===email)
  if(!user) return res.status(401).json({error:'invalid'})
  const ok = await bcrypt.compare(password, user.passwordHash)
  if(!ok) return res.status(401).json({error:'invalid'})
  const token = jwt.sign({ id: user.id, email: user.email }, SECRET, { expiresIn: '1h' })
  const refresh = jwt.sign({ id: user.id }, REFRESH_SECRET, { expiresIn: '30d' })
  res.json({ token, refresh, user: { id: user.id, email: user.email, name: user.name, role: user.role } })
})

app.post('/auth/refresh', async (req,res)=>{
  const { refresh } = req.body
  if(!refresh) return res.status(400).json({error:'missing'})
  try{
    const payload = jwt.verify(refresh, REFRESH_SECRET)
    await db.read()
    const user = db.data.users.find(u=>u.id===payload.id)
    if(!user) return res.status(401).json({error:'invalid'})
    const token = jwt.sign({ id: user.id, email: user.email }, SECRET, { expiresIn: '1h' })
    res.json({ token })
  }catch(e){
    return res.status(401).json({error:'invalid refresh'})
  }
})

app.post('/api/items', authenticate, upload.single('file'), async (req,res)=>{
  await db.read()
  const { tipo, titulo, descripcion, autor, precio } = req.body
  const file = req.file
  const item = { id: nanoid(), tipo, titulo, descripcion, autor, precio: Number(precio)||0, ownerId: req.user.id, fileName: file? file.filename: null, originalName: file? file.originalname: null, createdAt: new Date().toISOString().slice(0,10), purchases: [] }
  db.data.items.unshift(item); await db.write()
  res.json(item)
})

app.get('/api/items', async (req,res)=>{ await db.read(); res.json(db.data.items || []) })

app.delete('/api/items/:id', authenticate, async (req,res)=>{
  await db.read()
  const id = req.params.id
  const item = db.data.items.find(i=>i.id===id)
  if(!item) return res.status(404).json({error:'not found'})
  if(item.ownerId !== req.user.id){
    const requester = db.data.users.find(u=>u.id===req.user.id)
    if(!requester || requester.role !== 'admin') return res.status(403).json({error:'not owner or admin'})
  }
  db.data.items = db.data.items.filter(i=>i.id!==id)
  await db.write()
  res.json({ ok: true })
})

app.get('/api/download/:id', authenticate, async (req,res)=>{
  await db.read()
  const id = req.params.id
  const item = (db.data.items||[]).find(i=>i.id===id)
  if(!item) return res.status(404).send('not found')
  const userId = req.user.id
  const user = db.data.users.find(u=>u.id===userId)
  const isOwner = item.ownerId === userId
  const isAdmin = user && user.role === 'admin'
  const purchased = (item.purchases||[]).some(p=>p.buyerId===userId)
  if(item.precio > 0 && !(isOwner || isAdmin || purchased)){
    return res.status(403).json({ error: 'payment required' })
  }
  if(!item.fileName){
    const txt = `Recurso: ${item.titulo}\nAutor: ${item.autor}\nDescripcion: ${item.descripcion}`
    res.setHeader('Content-Disposition', 'attachment; filename='+ (item.titulo+'.txt'))
    return res.send(txt)
  }
  const p = path.join(uploadDir, item.fileName)
  res.download(p, item.originalName || item.fileName)
})

// Stripe create checkout session
app.post('/api/create-checkout-session', authenticate, async (req, res) => {
  const { itemId } = req.body
  if (!itemId) return res.status(400).json({ error: 'missing itemId' })
  await db.read()
  const item = (db.data.items || []).find(i => i.id === itemId)
  if (!item) return res.status(404).json({ error: 'item not found' })
  if (!item.precio || Number(item.precio) <= 0) return res.status(400).json({ error: 'item is free' })
  const priceMXN = Math.round(Number(item.precio) * 100)
  try {
    const session = await stripe.checkout.sessions.create({
      payment_method_types: ['card'],
      mode: 'payment',
      line_items: [{
        price_data: {
          currency: 'mxn',
          product_data: { name: item.titulo, description: item.descripcion || '' },
          unit_amount: priceMXN,
        },
        quantity: 1,
      }],
      metadata: { itemId: item.id, ownerId: item.ownerId },
      client_reference_id: req.user.id,
      success_url: `${process.env.FRONTEND_URL || 'http://localhost:5173'}/?checkout_success=1&session_id={CHECKOUT_SESSION_ID}`,
      cancel_url: `${process.env.FRONTEND_URL || 'http://localhost:5173'}/?checkout_cancel=1`,
    })
    res.json({ url: session.url })
  } catch (err) {
    console.error('Stripe create session error', err)
    res.status(500).json({ error: 'stripe_error' })
  }
})

// Webhook (must receive raw body)
app.post('/webhook', express.raw({ type: 'application/json' }), async (req, res) => {
  const sig = req.headers['stripe-signature']
  const endpointSecret = process.env.STRIPE_WEBHOOK_SECRET || ''
  let event
  try {
    event = stripe.webhooks.constructEvent(req.body, sig, endpointSecret)
  } catch (err) {
    console.error('Webhook signature verification failed.', err && err.message)
    return res.status(400).send(`Webhook Error: ${err && err.message}`)
  }
  if (event.type === 'checkout.session.completed') {
    const session = event.data.object
    const buyerId = session.client_reference_id
    const itemId = session.metadata && session.metadata.itemId
    if (itemId && buyerId) {
      await db.read()
      const item = db.data.items.find(i => i.id === itemId)
      if (item) {
        item.purchases = item.purchases || []
        const already = item.purchases.some(p => p.buyerId === buyerId)
        if (!already) {
          item.purchases.push({ at: new Date().toISOString().slice(0,10), buyerId })
          await db.write()
          console.log(`Marked purchase: item ${itemId} bought by ${buyerId}`)
        }
      }
    }
  }
  res.json({ received: true })
})

app.post('/api/purchase', authenticate, async (req,res)=>{
  // fallback simulated purchase if needed (not used when Stripe active)
  const { id } = req.body
  await db.read()
  const item = (db.data.items||[]).find(i=>i.id===id)
  if(!item) return res.status(404).json({error:'not found'})
  item.purchases = item.purchases || []
  item.purchases.push({ at: new Date().toISOString().slice(0,10), buyerId: req.user.id })
  await db.write()
  res.json({ ok: true })
})

app.get('/admin/users', authenticate, requireAdmin, async (req,res)=>{ await db.read(); res.json(db.data.users.map(u=>({ id:u.id, email:u.email, name:u.name, role:u.role, createdAt:u.createdAt }))) })

const PORT = process.env.PORT || 4000
app.listen(PORT, ()=> console.log('Server running on', PORT))
