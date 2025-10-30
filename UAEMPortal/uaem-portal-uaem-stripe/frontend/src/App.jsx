import React, {useState} from 'react'
import Header from './components/Header'
import Resources from './pages/Resources'
import Upload from './pages/Upload'
import Auth from './pages/Auth'
export default function App(){ const [view,setView]=useState('tareas'); const [user,setUser]=useState(localStorage.getItem('uaem_token')?{token:localStorage.getItem('uaem_token')}:null); return (<div className='min-h-screen'><Header view={view} setView={setView} user={user} setUser={setUser} /><main className='max-w-6xl mx-auto p-6'>{view==='tareas'&&<Resources type='tarea'/>}{view==='proyectos'&&<Resources type='proyecto'/>}{view==='upload'&&<Upload user={user}/>} {view==='auth'&&<Auth setUser={setUser}/>} </main></div>) }
