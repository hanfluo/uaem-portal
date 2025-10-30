import React, {useEffect,useState} from 'react'
import axios from 'axios'
export default function Resources({type}){
  const [items,setItems]=useState([]); const [q,setQ]=useState('')
  useEffect(()=>{ axios.get('/api/items').then(r=>setItems(r.data)).catch(()=>{}) },[])
  async function buy(i){
    if(i.precio<=0){ window.alert('Gratis'); return }
    try{ const token=localStorage.getItem('uaem_token'); const res=await axios.post('/api/create-checkout-session',{itemId:i.id},{headers:{Authorization:'Bearer '+token}}); if(res.data?.url) window.location=res.data.url; else window.alert('Error al iniciar pago') }catch(e){ console.error(e); window.alert('Error') }
  }
  return (<section><h2 className='text-2xl font-bold text-[var(--uaem-green)]'>{type==='tarea'?'Tareas':'Proyectos'}</h2><div className='mt-4 space-y-3'>{items.filter(it=>it.tipo===type && (it.titulo.toLowerCase().includes(q.toLowerCase())||it.descripcion.toLowerCase().includes(q.toLowerCase()))).map(i=>(<div key={i.id} className='p-4 border rounded flex items-center justify-between'><div><div className='font-semibold'>{i.titulo}</div><div className='text-sm text-gray-600'>{i.descripcion}</div></div><div className='flex items-center gap-2'>{i.precio>0? <div className='font-semibold'>${i.precio}</div>:<div className='text-sm text-gray-600'>Gratis</div>}<button onClick={()=>buy(i)} className='px-3 py-1 rounded bg-[var(--uaem-gold)] text-[var(--uaem-green)]'>{i.precio>0?'Comprar':'Descargar'}</button></div></div>))}</div></section>)
}
