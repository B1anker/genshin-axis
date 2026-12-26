import { createRoot } from 'react-dom/client'
import { ReviewApp } from '@/components/review/ReviewApp'
import '@/lib/locales/review'
import '@/styles/shadcn.css'

createRoot(document.getElementById('root')).render(<ReviewApp />)
