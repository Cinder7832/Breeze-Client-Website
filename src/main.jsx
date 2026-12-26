import React from 'react'
import ReactDOM from 'react-dom/client'
import App from './App.jsx'
import { startScrollbarActivity } from './scrollbarActivity'
import './index.css'

startScrollbarActivity()

ReactDOM.createRoot(document.getElementById('root')).render(
  <React.StrictMode>
    <App />
  </React.StrictMode>
)
