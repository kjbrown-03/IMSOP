import { useTranslation } from 'react-i18next'
import { BarChart3, MapPin } from 'lucide-react'
import DashboardShell from './DashboardShell'

export default function MinsanteLayout({ children }) {
  const { t } = useTranslation()
  const links = [
    { to: '/minsante/tableau-de-bord', label: t('shell.minsanteNav.dashboard'), icon: <BarChart3 className="w-5 h-5" /> },
    // Démonstration du parcours de mise en relation (présentation du
    // 3 décembre 2026) : l'annuaire public, où ce compte peut simuler le
    // paiement. À retirer avec ROLES_SIMULATION.
    { to: '/annuaire/traditionnel', label: t('shell.minsanteNav.annuaire'), icon: <MapPin className="w-5 h-5" /> },
  ]
  return (
    <DashboardShell title="IMSOP MINSANTÉ" links={links} profileTo="/profil">
      {children}
    </DashboardShell>
  )
}
