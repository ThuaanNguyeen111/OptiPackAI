import { useEffect } from 'react'
import { EditorialFooter } from '../components/landing/editorial/EditorialFooter'
import { EditorialNav } from '../components/landing/editorial/EditorialNav'
import { EditorialServices } from '../components/landing/editorial/EditorialServices'
import { OrderStory } from '../components/landing/editorial/story/OrderStory'
import '../components/landing/editorial/editorial-landing.css'
import { scrollLandingSection } from '../components/landing/scroll-landing'

export function LandingPage() {
  useEffect(() => {
    if (window.location.hash) {
      scrollLandingSection(window.location.hash)
    }
  }, [])

  return (
    <div className="editorial-landing">
      <EditorialNav />
      <main>
        <OrderStory />
        <EditorialServices />
      </main>
      <EditorialFooter />
    </div>
  )
}
