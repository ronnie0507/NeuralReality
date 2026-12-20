import React from 'react'
import ReactDOM from 'react-dom/client'
import { Calibration } from './arena/Calibration'
import App from './App'
import './styles.css'
import './experience/experience.css'

ReactDOM.createRoot(document.getElementById('root')!).render(
  <React.StrictMode>
    {new URLSearchParams(location.search).has('calibrate') ? (
      <Calibration />
    ) : (
      <App />
    )}
  </React.StrictMode>,
)
