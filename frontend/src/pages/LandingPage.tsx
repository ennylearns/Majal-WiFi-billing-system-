import React, { useEffect } from 'react'
import { Link } from 'react-router-dom'
import { ArrowRight, Check, CreditCard, Router as RouterIcon, ShieldCheck, Wifi } from 'lucide-react'
import { MajalLogo } from '../components/MajalLogo'

const FEATURES = [
  {
    icon: RouterIcon,
    title: 'One-Line WireGuard Provisioning',
    description:
      'Connect MikroTik routers behind CGNAT or LTE in minutes. Majal configures your encrypted tunnel, hotspot bridge, and walled garden automatically.',
  },
  {
    icon: CreditCard,
    title: 'Direct BYO Payment Gateways',
    description:
      'Plug in your own Paystack or Bachs.io merchant keys. Customer WiFi payments settle straight to your account with zero platform escrow.',
  },
  {
    icon: ShieldCheck,
    title: 'Anti-Share & Free Trial Controls',
    description:
      'Stop tethering abuse with single-device login limits and TTL=1 enforcement, plus 10-minute Free Trials with 24-hour MAC cooldowns.',
  },
  {
    icon: Wifi,
    title: 'Branded Captive Portal',
    description:
      'Every operator gets a shareable captive portal URL with custom business name, logo, support contact, and instant session fulfillment.',
  },
] as const

const INCLUDED_ITEMS = [
  'Up to 5 MikroTik routers included by default',
  'Unlimited WiFi plans, customers, and sessions',
  'Direct Paystack & Bachs.io merchant integration',
  'Encrypted WireGuard management tunnels',
  '7-day free trial — no card required to start',
] as const

const LandingPage: React.FC = () => {
  useEffect(() => {
    document.documentElement.classList.add('admin-scrollbar')
    return () => {
      document.documentElement.classList.remove('admin-scrollbar')
    }
  }, [])

  return (
    <div className="admin-shell min-h-screen bg-admin-canvas text-admin-text antialiased flex flex-col">
      <header className="border-b border-admin-border bg-admin-canvas">
        <div className="max-w-5xl mx-auto px-6 h-14 flex items-center justify-between gap-4">
          <MajalLogo />

          <nav className="flex items-center gap-4">
            <a
              href="#features"
              className="hidden sm:inline-block text-[13px] text-admin-text-secondary hover:text-admin-text transition-colors"
            >
              Features
            </a>
            <a
              href="#pricing"
              className="hidden sm:inline-block text-[13px] text-admin-text-secondary hover:text-admin-text transition-colors"
            >
              Pricing
            </a>
            <Link
              to="/admin/login"
              className="px-3 py-1.5 rounded-control bg-admin-control border border-admin-border text-[13px] font-medium text-admin-text hover:border-admin-border-strong transition-colors"
            >
              Login
            </Link>
            <Link
              to="/signup"
              className="px-3.5 py-1.5 rounded-control bg-admin-accent text-admin-accent-on text-[13px] font-medium hover:opacity-90 transition-opacity"
            >
              Start 7-Day Free Trial
            </Link>
          </nav>
        </div>
      </header>

      <main className="flex-1">
        <section className="border-b border-admin-border">
          <div className="max-w-5xl mx-auto px-6 py-20 sm:py-28">
            <div className="max-w-2xl space-y-6">
              <div className="inline-flex items-center gap-2 px-2.5 py-1 rounded-badge bg-admin-surface border border-admin-border text-[11px] font-mono uppercase tracking-[0.06em] text-admin-text-secondary">
                <span className="w-1.5 h-1.5 rounded-full bg-admin-accent" />
                <span>Multi-Tenant Hotspot Billing</span>
              </div>

              <h1 className="font-display text-3xl sm:text-[42px] font-semibold tracking-[-0.03em] leading-[1.12] text-admin-text">
                Turn any MikroTik router into a self-serve WiFi business.
              </h1>

              <p className="text-[15px] leading-relaxed text-admin-text-secondary max-w-xl">
                Launch your branded captive portal, provision MikroTik routers over WireGuard, and
                collect customer payments directly into your Paystack or Bachs.io account — for a
                flat ₦8,000/month.
              </p>

              <div className="flex flex-wrap items-center gap-3 pt-2">
                <Link
                  to="/signup"
                  className="inline-flex items-center gap-2 h-10 px-5 rounded-control bg-admin-accent text-admin-accent-on text-[13px] font-medium hover:opacity-90 transition-opacity"
                >
                  <span>Start 7-Day Free Trial</span>
                  <ArrowRight className="w-4 h-4" />
                </Link>
                <Link
                  to="/admin/login"
                  className="inline-flex items-center h-10 px-4 rounded-control bg-admin-control border border-admin-border text-[13px] font-medium text-admin-text hover:border-admin-border-strong transition-colors"
                >
                  Sign in to Console
                </Link>
              </div>
            </div>
          </div>
        </section>

        <section id="features" className="border-b border-admin-border">
          <div className="max-w-5xl mx-auto px-6 py-16 sm:py-20 space-y-10">
            <div className="space-y-2">
              <div className="text-[11px] font-mono uppercase tracking-[0.06em] text-admin-text-muted">
                Platform Capabilities
              </div>
              <h2 className="font-display text-2xl font-semibold tracking-[-0.02em] text-admin-text">
                Built for Nigerian micro-ISPs, hostels, and estates.
              </h2>
            </div>

            <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
              {FEATURES.map((feature) => {
                const Icon = feature.icon
                return (
                  <div
                    key={feature.title}
                    className="p-6 rounded-[10px] bg-admin-surface border border-admin-border space-y-3"
                  >
                    <div className="w-8 h-8 rounded-control bg-admin-control border border-admin-border flex items-center justify-center">
                      <Icon className="w-4 h-4 text-admin-accent" />
                    </div>
                    <h3 className="font-display text-base font-semibold text-admin-text">
                      {feature.title}
                    </h3>
                    <p className="text-[13px] leading-relaxed text-admin-text-secondary">
                      {feature.description}
                    </p>
                  </div>
                )
              })}
            </div>
          </div>
        </section>

        <section id="pricing" className="py-16 sm:py-20">
          <div className="max-w-5xl mx-auto px-6">
            <div className="grid grid-cols-1 lg:grid-cols-[1fr_400px] gap-10 items-start">
              <div className="space-y-4">
                <div className="text-[11px] font-mono uppercase tracking-[0.06em] text-admin-text-muted">
                  Transparent Pricing
                </div>
                <h2 className="font-display text-2xl font-semibold tracking-[-0.02em] text-admin-text">
                  One flat fee. Keep 100% of your WiFi revenue.
                </h2>
                <p className="text-[14px] leading-relaxed text-admin-text-secondary max-w-lg">
                  We never take a percentage cut of your customer transactions. Pay a single monthly
                  subscription to run your entire hotspot operation.
                </p>
              </div>

              <div className="p-6 rounded-[10px] bg-admin-surface border border-admin-border space-y-6">
                <div className="space-y-1">
                  <div className="text-[11px] font-mono uppercase tracking-[0.06em] text-admin-text-muted">
                    Operator Plan
                  </div>
                  <div className="flex items-baseline gap-1.5">
                    <span className="font-sans text-3xl font-semibold tracking-[-0.02em] tabular-nums text-admin-text">
                      ₦8,000
                    </span>
                    <span className="text-xs text-admin-text-muted">/ month</span>
                  </div>
                </div>

                <ul className="space-y-2.5 border-t border-admin-border pt-5">
                  {INCLUDED_ITEMS.map((item) => (
                    <li key={item} className="flex items-start gap-2.5 text-[13px] text-admin-text-secondary">
                      <Check className="w-4 h-4 text-admin-accent shrink-0 mt-0.5" />
                      <span>{item}</span>
                    </li>
                  ))}
                </ul>

                <Link
                  to="/signup"
                  className="w-full h-10 rounded-control bg-admin-accent text-admin-accent-on text-[13px] font-medium hover:opacity-90 transition-opacity flex items-center justify-center gap-2"
                >
                  <span>Start 7-Day Free Trial</span>
                  <ArrowRight className="w-4 h-4" />
                </Link>
              </div>
            </div>
          </div>
        </section>
      </main>

      <footer className="border-t border-admin-border bg-admin-canvas py-6">
        <div className="max-w-5xl mx-auto px-6 flex flex-col sm:flex-row items-center justify-between gap-4 text-xs text-admin-text-muted">
          <span>Majal WiFi — Self-Serve Hotspot & Billing Platform</span>
          <div className="flex items-center gap-4">
            <Link to="/admin/login" className="hover:text-admin-text transition-colors">
              Operator Login
            </Link>
            <Link to="/signup" className="hover:text-admin-text transition-colors">
              Create Account
            </Link>
          </div>
        </div>
      </footer>
    </div>
  )
}

export default LandingPage
