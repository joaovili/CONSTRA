import { lazy, Suspense } from 'react'
import { BrowserRouter, Route, Routes } from 'react-router-dom'
import ErrorBoundary from './components/ErrorBoundary'
import Layout from './components/Layout'
import { PwaProvider } from './lib/PwaProvider'
import { RestTimerProvider } from './lib/RestTimerProvider'

const Home = lazy(() => import('./pages/Home'))
const Library = lazy(() => import('./pages/Library'))
const RoutineDetail = lazy(() => import('./pages/RoutineDetail'))
const SessionPage = lazy(() => import('./pages/Session'))
const Cardio = lazy(() => import('./pages/Cardio'))
const CardioSessionPage = lazy(() => import('./pages/CardioSession'))
const Progress = lazy(() => import('./pages/Progress'))
const Settings = lazy(() => import('./pages/Settings'))

export default function App() {
  return (
    <BrowserRouter>
      <ErrorBoundary>
        <PwaProvider>
          <RestTimerProvider>
            <Layout>
              <Suspense fallback={<p role="status" className="text-zinc-400">Carregando...</p>}>
                <Routes>
                  <Route path="/" element={<Home />} />
                  <Route path="/biblioteca" element={<Library />} />
                  <Route path="/rotina/nova" element={<RoutineDetail />} />
                  <Route path="/rotina/:id" element={<RoutineDetail />} />
                  <Route path="/sessao/:id" element={<SessionPage />} />
                  <Route path="/cardio" element={<Cardio />} />
                  <Route path="/cardio/nova" element={<CardioSessionPage />} />
                  <Route path="/cardio/:id" element={<CardioSessionPage />} />
                  <Route path="/progresso" element={<Progress />} />
                  <Route path="/ajustes" element={<Settings />} />
                </Routes>
              </Suspense>
            </Layout>
          </RestTimerProvider>
        </PwaProvider>
      </ErrorBoundary>
    </BrowserRouter>
  )
}
