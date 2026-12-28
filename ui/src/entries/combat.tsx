import { createRoot } from 'react-dom/client'
import { CombatReportApp } from '@/components/combat/CombatReportApp'
import '@/lib/locales/combat'
import '@/styles/shadcn.css'
import '@/styles/rotation.css'

createRoot(document.getElementById('root')!).render(<CombatReportApp />)
