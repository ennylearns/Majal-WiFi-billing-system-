import React, { useCallback, useEffect, useRef, useState } from 'react'
import { Link } from 'react-router-dom'
import { ArrowRight, Check, ChevronDown, ShieldCheck, Terminal, Wifi } from 'lucide-react'
import { MajalLogo } from '../components/MajalLogo'

type StageTab = 'dashboard' | 'portal' | 'setup'

const SMOOTH_EASE = 'ease-[cubic-bezier(0.22,1,0.36,1)]'
const SMOOTH = `duration-500 ${SMOOTH_EASE}`

const LANDING_COPY = {
  headline: 'Run a WiFi business without the headache.',
  subheadline:
    'Customers connect to your WiFi, pick a plan, and pay on their device—money goes straight to your Paystack or Bachs.io account. Works with any MikroTik router.',
  primaryCta: 'Start 7-Day Free Trial',
  secondaryCta: 'Sign in',
  steps: [
    {
      num: '01',
      title: 'Connect your router',
      description:
        'Paste one setup command into your MikroTik. Works with Starlink, fiber, or 4G/5G—no static IP needed.',
    },
    {
      num: '02',
      title: 'Set your plans & payouts',
      description:
        'Choose your prices (hourly, daily, weekly) and link your Paystack or Bachs.io account.',
    },
    {
      num: '03',
      title: 'Customers pay & get online',
      description:
        'Anyone on your WiFi sees a login page with your business name and logo, pays on their device, and connects immediately.',
    },
  ],
  capabilities: [
    {
      num: '01',
      tag: 'Setup',
      title: '5-minute router setup',
      description:
        'Paste one setup command into your MikroTik. Works with Starlink, fiber, or 4G/5G—no static IP needed.',
    },
    {
      num: '02',
      tag: 'Payouts',
      title: 'Money goes straight to you',
      description:
        'Link your Paystack or Bachs.io account. Customer payments settle directly to you with 0% commission.',
    },
    {
      num: '03',
      tag: 'Control',
      title: 'Optional sharing protection & free trials',
      description:
        'Turn on Anti-Share per router to lock plans to one device, and let new users test your WiFi for 10 minutes before buying.',
    },
    {
      num: '04',
      tag: 'Customer experience',
      title: 'Your name & logo on the login page',
      description:
        'Customers see your business name, logo, and support contact, pay on their device, and get online immediately.',
    },
  ],
  pricing: {
    eyebrow: 'Simple Pricing',
    description:
      'We never take a percentage cut of your customer payments. Pay one monthly fee to run your entire WiFi business.',
    features: [
      'Up to 5 MikroTik routers',
      'Unlimited plans & users',
      'Direct to Paystack or Bach.io',
      '7-day free trial (no card)',
    ],
  },
  faqs: [
    {
      q: 'What hardware do I need?',
      a: 'Any MikroTik router running RouterOS v7. It works with Starlink, fiber, or SIM/LTE internet—no static IP required.',
    },
    {
      q: 'Do you take a percentage of my WiFi sales?',
      a: 'No. Customers pay directly into your own Paystack or Bachs.io account. You only pay the flat ₦8,000/month platform fee.',
    },
    {
      q: 'Can someone buy one plan and share it with friends?',
      a: 'Not if you turn on Anti-Share for that router. When Anti-Share is on, each paid plan locks to one device and blocks hotspot sharing.',
    },
    {
      q: 'How many routers can I manage?',
      a: 'Up to 5 MikroTik routers are included in your ₦8,000/month plan, with unlimited plans, customers, and sessions.',
    },
  ],
  samplePlans: [
    { name: '2 Hours', price: '₦200', detail: 'Fast browsing' },
    { name: '24 Hours', price: '₦500', detail: 'Most popular' },
    { name: '7 Days', price: '₦2,500', detail: 'Full week access' },
  ],
  samplePayments: [
    { phone: '0803 ••• 4192', plan: '24 Hours', amount: '₦500', ago: '2m ago' },
    { phone: '0901 ••• 8820', plan: '7 Days', amount: '₦2,500', ago: '9m ago' },
    { phone: '0706 ••• 1154', plan: '2 Hours', amount: '₦200', ago: '14m ago' },
  ],
} as const

function useScrollActiveIndex(count: number) {
  const [active, setActive] = useState<number>(0)
  const nodesRef = useRef<(HTMLElement | null)[]>([])

  useEffect(() => {
    if (typeof IntersectionObserver === 'undefined') {
      return
    }
    const observer = new IntersectionObserver(
      (entries) => {
        entries.forEach((entry) => {
          if (entry.isIntersecting) {
            setActive(Number((entry.target as HTMLElement).dataset.stepIndex))
          }
        })
      },
      { rootMargin: '-45% 0px -45% 0px' }
    )

    nodesRef.current.slice(0, count).forEach((node) => node && observer.observe(node))
    return () => observer.disconnect()
  }, [count])

  const registerNode = useCallback(
    (index: number) => (node: HTMLElement | null) => {
      nodesRef.current[index] = node
    },
    []
  )

  return { active, registerNode }
}

const Collapsible: React.FC<{ open: boolean; children: React.ReactNode }> = ({
  open,
  children,
}) => (
  <div
    className={`grid transition-[grid-template-rows,opacity] ${SMOOTH} ${
      open ? 'grid-rows-[1fr] opacity-100' : 'grid-rows-[0fr] opacity-0'
    }`}
  >
    <div className="overflow-hidden">{children}</div>
  </div>
)

const StepPanelContent: React.FC<{ index: number }> = ({ index }) => {
  if (index === 0) {
    return (
      <div className="space-y-4 font-mono text-[12px]">
        <div className="flex items-center gap-2 text-admin-text-muted text-[11px]">
          <Terminal className="w-3.5 h-3.5 text-admin-accent" />
          <span>MikroTik WinBox Terminal</span>
        </div>
        <div className="p-3.5 rounded-control bg-admin-canvas border border-admin-border text-admin-text break-all">
          /tool fetch url=&quot;https://mvisp.tech/setup/block-a.rsc&quot;; /import majal.rsc
        </div>
        <span className="inline-flex items-center gap-2 px-3 py-1.5 rounded-control bg-admin-accent-bg text-admin-text text-[11px]">
          <span className="w-1.5 h-1.5 rounded-full bg-admin-accent" />
          Router linked · Ready
        </span>
      </div>
    )
  }

  if (index === 1) {
    return (
      <div className="space-y-4">
        <div className="text-[11px] font-mono text-admin-text-muted">Your plans</div>
        <div className="flex flex-wrap gap-2">
          {LANDING_COPY.samplePlans.map((plan) => (
            <div
              key={plan.name}
              className="px-3.5 py-2 rounded-control bg-admin-canvas border border-admin-border text-[12px] flex items-center gap-2.5"
            >
              <span className="text-admin-text-secondary">{plan.name}</span>
              <span className="font-mono font-semibold text-admin-text">{plan.price}</span>
            </div>
          ))}
        </div>
        <span className="inline-flex font-mono text-[11px] px-3 py-1.5 rounded-control bg-admin-canvas border border-admin-border text-admin-text">
          Paystack · Connected (0% cut)
        </span>
      </div>
    )
  }

  return (
    <div className="space-y-4">
      <div className="flex items-center gap-3">
        <div className="w-9 h-9 rounded-control bg-admin-accent-bg flex items-center justify-center">
          <Wifi className="w-4 h-4 text-admin-accent" />
        </div>
        <div>
          <div className="text-[14px] font-medium text-admin-text">
            0803 ••• 4192 paid ₦500 for 24 Hours
          </div>
          <div className="text-[12px] text-admin-text-muted">
            Settled to your Paystack · Device online immediately
          </div>
        </div>
      </div>
      <span className="inline-flex items-center gap-1.5 font-mono text-[11px] text-admin-accent">
        <Check className="w-3.5 h-3.5" />
        Active Session
      </span>
    </div>
  )
}

const HeroSection: React.FC = () => {
  const [stageTab, setStageTab] = useState<StageTab>('dashboard')
  const [selectedPlanIdx, setSelectedPlanIdx] = useState<number>(1)

  const selectedPlan = LANDING_COPY.samplePlans[selectedPlanIdx]

  return (
    <section className="border-b border-admin-border bg-gradient-to-br from-[#14233F] via-[#131413] to-[#131413]">
      <div className="max-w-5xl mx-auto px-6 pt-16 sm:pt-24 pb-16 space-y-12">
        <div className="max-w-2xl mx-auto text-center space-y-5">
          <h1 className="font-display text-4xl sm:text-[50px] font-semibold tracking-[-0.03em] leading-[1.06] text-admin-text">
            {LANDING_COPY.headline}
          </h1>

          <p className="text-[15px] leading-relaxed text-admin-text-secondary max-w-xl mx-auto">
            {LANDING_COPY.subheadline}
          </p>

          <div className="pt-2 flex flex-wrap items-center justify-center gap-3">
            <Link
              to="/signup"
              className="inline-flex items-center gap-2 h-10 px-5 rounded-control bg-admin-accent text-admin-accent-on text-[13px] font-medium hover:opacity-90 transition-opacity"
            >
              <span>{LANDING_COPY.primaryCta}</span>
              <ArrowRight className="w-4 h-4" />
            </Link>
            <Link
              to="/admin/login"
              className="inline-flex items-center h-10 px-4 rounded-control bg-admin-control border border-admin-border text-[13px] font-medium text-admin-text hover:border-admin-border-strong transition-colors"
            >
              {LANDING_COPY.secondaryCta}
            </Link>
          </div>
        </div>

        <div className="rounded-[12px] bg-admin-surface border border-admin-border overflow-hidden">
          <div className="px-4 py-2.5 border-b border-admin-border bg-admin-canvas flex flex-wrap items-center justify-between gap-3">
            <div className="inline-flex items-center gap-1 p-1 rounded-control bg-admin-surface border border-admin-border">
              {(
                [
                  ['dashboard', 'Admin Dashboard'],
                  ['portal', 'Customer WiFi Login'],
                  ['setup', '1-Line Router Setup'],
                ] as const
              ).map(([key, label]) => (
                <button
                  key={key}
                  type="button"
                  onClick={() => setStageTab(key)}
                  className={`px-3 py-1 rounded-[6px] text-[12px] font-medium transition-colors ${
                    stageTab === key
                      ? 'bg-admin-control text-admin-text border border-admin-border-strong'
                      : 'text-admin-text-muted hover:text-admin-text'
                  }`}
                >
                  {label}
                </button>
              ))}
            </div>
            <span className="text-[11px] font-mono text-admin-text-muted">
              Interactive preview
            </span>
          </div>

          {stageTab === 'dashboard' && (
            <div className="grid grid-cols-1 md:grid-cols-[190px_1fr] min-h-[340px] animate-landing-fade">
              <aside className="hidden md:flex flex-col border-r border-admin-border bg-admin-canvas/60 p-3 space-y-1 text-[12px]">
                <div className="px-2.5 py-2 text-[11px] font-mono uppercase tracking-[0.06em] text-admin-text-muted">
                  Greenview WiFi
                </div>
                {['Overview', 'Routers (3)', 'WiFi Plans', 'Active Users', 'Payments', 'Settings'].map(
                  (item, idx) => (
                    <div
                      key={item}
                      className={`px-2.5 py-1.5 rounded-control ${
                        idx === 0
                          ? 'bg-admin-surface text-admin-text font-medium'
                          : 'text-admin-text-muted'
                      }`}
                    >
                      {item}
                    </div>
                  )
                )}
              </aside>

              <div className="p-6 space-y-5">
                <div className="grid grid-cols-2 sm:grid-cols-4 gap-3">
                  {[
                    ['Today', '₦18,400'],
                    ['This Month', '₦148,500'],
                    ['Online Users', '42'],
                    ['Routers Ready', '3 / 3'],
                  ].map(([label, value], idx) => (
                    <div
                      key={label}
                      className={`p-3.5 rounded-control border ${
                        idx === 1
                          ? 'border-admin-accent/35 bg-gradient-to-br from-[#14233F] via-[#181A19] to-[#181A19] shadow-[inset_0_1px_0_rgba(255,255,255,0.05)]'
                          : 'bg-admin-canvas border-admin-border'
                      }`}
                    >
                      <div className="text-[10px] font-mono uppercase tracking-[0.05em] text-admin-text-muted">
                        {label}
                      </div>
                      <div className="mt-1 text-xl font-semibold tabular-nums text-admin-text">
                        {value}
                      </div>
                    </div>
                  ))}
                </div>

                <div className="grid grid-cols-1 lg:grid-cols-2 gap-4">
                  <div className="rounded-control border border-admin-border bg-admin-canvas overflow-hidden">
                    <div className="px-3.5 py-2.5 border-b border-admin-border text-[11px] font-mono text-admin-text-muted">
                      Routers
                    </div>
                    <div className="divide-y divide-admin-border text-[12px]">
                      {[
                        ['Block A Hostel', 'Online · 19 users', 'Anti-Share ON'],
                        ['Block B Hostel', 'Online · 15 users', 'Anti-Share ON'],
                        ['Lounge Starlink', 'Online · 8 users', 'Anti-Share OFF'],
                      ].map(([name, status, protection]) => (
                        <div
                          key={name}
                          className="px-3.5 py-2.5 flex items-center justify-between gap-2"
                        >
                          <div>
                            <div className="font-medium text-admin-text">{name}</div>
                            <div className="text-[11px] text-admin-text-muted">{status}</div>
                          </div>
                          <span className="text-[10px] font-mono px-2 py-0.5 rounded-badge bg-admin-surface border border-admin-border text-admin-text-secondary">
                            {protection}
                          </span>
                        </div>
                      ))}
                    </div>
                  </div>

                  <div className="rounded-control border border-admin-border bg-admin-canvas overflow-hidden">
                    <div className="px-3.5 py-2.5 border-b border-admin-border text-[11px] font-mono text-admin-text-muted">
                      Recent Payments (Paystack)
                    </div>
                    <div className="divide-y divide-admin-border text-[12px]">
                      {LANDING_COPY.samplePayments.map((payment) => (
                        <div
                          key={payment.phone}
                          className="px-3.5 py-2.5 flex items-center justify-between"
                        >
                          <div>
                            <div className="font-mono text-admin-text">{payment.phone}</div>
                            <div className="text-[11px] text-admin-text-muted">
                              {payment.plan} · {payment.ago}
                            </div>
                          </div>
                          <span className="font-semibold tabular-nums text-admin-text">
                            {payment.amount}
                          </span>
                        </div>
                      ))}
                    </div>
                  </div>
                </div>
              </div>
            </div>
          )}

          {stageTab === 'portal' && (
            <div className="p-6 sm:p-10 flex flex-col items-center justify-center min-h-[340px] bg-admin-canvas/40 animate-landing-fade">
              <div className="w-full max-w-sm rounded-[10px] bg-admin-canvas border border-admin-border-strong p-5 space-y-4">
                <div className="flex items-center gap-2.5">
                  <div className="w-8 h-8 rounded-control bg-admin-accent/20 border border-admin-accent/40 flex items-center justify-center">
                    <Wifi className="w-4 h-4 text-admin-accent" />
                  </div>
                  <div>
                    <div className="text-sm font-semibold text-admin-text">
                      Greenview Hostel WiFi
                    </div>
                    <div className="text-[11px] text-admin-text-muted">
                      Pick a plan and pay on your device
                    </div>
                  </div>
                </div>

                <div className="space-y-2">
                  {LANDING_COPY.samplePlans.map((plan, index) => (
                    <button
                      key={plan.name}
                      type="button"
                      onClick={() => setSelectedPlanIdx(index)}
                      className={`w-full px-3.5 py-2.5 rounded-control border text-left flex items-center justify-between transition-colors ${
                        selectedPlanIdx === index
                          ? 'bg-admin-accent-bg/60 border-admin-accent text-admin-text'
                          : 'bg-admin-surface border-admin-border text-admin-text-secondary hover:border-admin-border-strong'
                      }`}
                    >
                      <div>
                        <div className="text-[13px] font-medium text-admin-text">
                          {plan.name}
                        </div>
                        <div className="text-[11px] text-admin-text-muted">
                          {plan.detail}
                        </div>
                      </div>
                      <span className="text-sm font-semibold tabular-nums text-admin-text">
                        {plan.price}
                      </span>
                    </button>
                  ))}
                </div>

                <div className="space-y-2">
                  <div className="w-full h-9 rounded-control bg-admin-accent text-admin-accent-on text-[13px] font-medium flex items-center justify-center">
                    Pay {selectedPlan.price} &amp; Get Online
                  </div>
                  <div className="w-full h-8 rounded-control bg-admin-surface border border-admin-border text-admin-text-secondary text-[12px] flex items-center justify-center">
                    Or try 10 minutes free
                  </div>
                </div>
              </div>
            </div>
          )}

          {stageTab === 'setup' && (
            <div className="p-6 sm:p-10 min-h-[340px] flex flex-col justify-center max-w-2xl mx-auto space-y-5 animate-landing-fade">
              <div className="space-y-1">
                <div className="text-[11px] font-mono uppercase tracking-[0.06em] text-admin-text-muted">
                  RouterOS v7 Terminal
                </div>
                <div className="text-base font-semibold text-admin-text">
                  Paste once in WinBox — Majal configures the rest automatically.
                </div>
              </div>

              <div className="p-4 rounded-control bg-admin-canvas border border-admin-border font-mono text-[12px] text-admin-text-secondary overflow-x-auto">
                /tool fetch url=&quot;https://mvisp.tech/api/routers/setup/greenview-block-a.rsc&quot;
                dst-path=majal.rsc; /import majal.rsc
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-3 gap-3 text-[12px]">
                {[
                  'Works behind Starlink & 4G/5G',
                  'No static IP needed',
                  'Auto-verifies in 60 seconds',
                ].map((item) => (
                  <div
                    key={item}
                    className="px-3 py-2.5 rounded-control bg-admin-canvas border border-admin-border flex items-center gap-2 text-admin-text-secondary"
                  >
                    <Check className="w-3.5 h-3.5 text-admin-accent shrink-0" />
                    <span>{item}</span>
                  </div>
                ))}
              </div>
            </div>
          )}
        </div>
      </div>
    </section>
  )
}

const HowItWorksSection: React.FC = () => {
  const { active, registerNode } = useScrollActiveIndex(LANDING_COPY.steps.length)

  return (
    <section id="how-it-works" className="border-b border-admin-border">
      <div className="max-w-5xl mx-auto px-6 py-16 sm:py-20 space-y-6">
        <div className="flex flex-col sm:flex-row sm:items-end justify-between gap-4">
          <div className="space-y-2">
            <div className="text-[11px] font-mono uppercase tracking-[0.06em] text-admin-text-muted">
              How It Works
            </div>
            <h2 className="font-display text-2xl sm:text-[28px] font-semibold tracking-[-0.02em] text-admin-text">
              Connected in minutes. Running all day.
            </h2>
          </div>
          <span className="hidden md:inline text-[11px] font-mono text-admin-text-muted">
            Scroll to follow the setup
          </span>
        </div>

        <div className="grid grid-cols-1 md:grid-cols-[1fr_1.1fr] gap-12">
          <div>
            {LANDING_COPY.steps.map((step, index) => {
              const isActive = active === index
              return (
                <div
                  key={step.num}
                  ref={registerNode(index)}
                  data-step-index={index}
                  className="py-10 md:min-h-[46vh] flex flex-col justify-center space-y-3"
                >
                  <div
                    className={`font-mono text-[11px] transition-colors duration-700 ${SMOOTH_EASE} ${
                      isActive ? 'text-admin-accent' : 'text-admin-text-muted'
                    }`}
                  >
                    STEP {step.num} / 0{LANDING_COPY.steps.length}
                  </div>
                  <h3
                    className={`font-display text-xl sm:text-2xl font-semibold tracking-[-0.02em] transition-[color,transform] duration-700 ${SMOOTH_EASE} ${
                      isActive
                        ? 'text-admin-text translate-x-0'
                        : 'text-admin-text-muted md:-translate-x-1'
                    }`}
                  >
                    {step.title}
                  </h3>
                  <p
                    className={`text-[14px] leading-relaxed max-w-md transition-colors duration-700 ${SMOOTH_EASE} ${
                      isActive ? 'text-admin-text-secondary' : 'text-admin-text-muted/70'
                    }`}
                  >
                    {step.description}
                  </p>
                  <div className="md:hidden pt-3 rounded-[10px] border border-admin-border bg-admin-surface p-5">
                    <StepPanelContent index={index} />
                  </div>
                </div>
              )
            })}
          </div>

          <div className="hidden md:block">
            <div className="sticky top-[calc(50vh-130px)] space-y-4">
              <div className="rounded-[10px] border border-admin-border bg-admin-surface p-8 min-h-[230px] flex items-center">
                <div className="grid w-full">
                  {LANDING_COPY.steps.map((step, index) => (
                    <div
                      key={step.num}
                      aria-hidden={active !== index}
                      className={`[grid-area:1/1] transition-[opacity,transform,filter] duration-700 ${SMOOTH_EASE} ${
                        active === index
                          ? 'opacity-100 translate-y-0 blur-0'
                          : 'opacity-0 translate-y-2 blur-[3px] pointer-events-none'
                      }`}
                    >
                      <StepPanelContent index={index} />
                    </div>
                  ))}
                </div>
              </div>
              <div className="flex items-center gap-2">
                {LANDING_COPY.steps.map((step, index) => (
                  <span
                    key={step.num}
                    className={`h-[2px] rounded-full transition-[width,background-color] duration-700 ${SMOOTH_EASE} ${
                      active === index ? 'w-10 bg-admin-accent' : 'w-4 bg-admin-border-strong'
                    }`}
                  />
                ))}
              </div>
            </div>
          </div>
        </div>
      </div>
    </section>
  )
}

const CapabilitiesSection: React.FC = () => {
  const [activeCap, setActiveCap] = useState<number>(0)
  const [antiShareOn, setAntiShareOn] = useState<boolean>(true)
  const feature = LANDING_COPY.capabilities[activeCap]

  return (
    <section id="capabilities" className="border-b border-admin-border">
      <div className="max-w-5xl mx-auto px-6 py-16 sm:py-20 space-y-10">
        <div className="space-y-2">
          <div className="text-[11px] font-mono uppercase tracking-[0.06em] text-admin-text-muted">
            Capabilities
          </div>
          <h2 className="font-display text-2xl sm:text-[28px] font-semibold tracking-[-0.02em] text-admin-text">
            Built for daily WiFi operations.
          </h2>
        </div>

        <div className="grid grid-cols-1 lg:grid-cols-2 gap-8 items-start">
          <div className="divide-y divide-admin-border border-y border-admin-border">
            {LANDING_COPY.capabilities.map((item, index) => {
              const isSelected = activeCap === index
              return (
                <button
                  key={item.title}
                  type="button"
                  onClick={() => setActiveCap(index)}
                  className={`w-full text-left py-4 pl-4 pr-3 border-l-2 transition-colors ${SMOOTH} ${
                    isSelected
                      ? 'border-l-admin-accent bg-admin-surface/60'
                      : 'border-l-transparent hover:bg-admin-surface/30'
                  }`}
                >
                  <span className="text-[10px] font-mono uppercase tracking-[0.06em] text-admin-text-muted block">
                    {item.num} · {item.tag}
                  </span>
                  <div className="mt-1 font-display text-[15px] font-semibold text-admin-text">
                    {item.title}
                  </div>
                  <Collapsible open={isSelected}>
                    <p className="pt-1.5 text-[13px] leading-relaxed text-admin-text-secondary">
                      {item.description}
                    </p>
                  </Collapsible>
                </button>
              )
            })}
          </div>

          <div className="rounded-[10px] bg-admin-surface border border-admin-border p-6 min-h-[280px] flex flex-col justify-between gap-6">
            <div className="text-[11px] font-mono uppercase tracking-[0.06em] text-admin-text-muted">
              {feature.num} · {feature.tag}
            </div>

            <div className="grid">
              {LANDING_COPY.capabilities.map((item, index) => (
                <div
                  key={item.title}
                  aria-hidden={activeCap !== index}
                  className={`[grid-area:1/1] transition-[opacity,transform,filter] ${SMOOTH} ${
                    activeCap === index
                      ? 'opacity-100 translate-y-0 blur-0'
                      : 'opacity-0 translate-y-1.5 blur-[2px] pointer-events-none'
                  }`}
                >
                  {index === 0 && (
                    <div className="space-y-3 font-mono text-[12px]">
                      <div className="p-3.5 rounded-control bg-admin-canvas border border-admin-border text-admin-text-secondary">
                        /tool fetch url=&quot;https://mvisp.tech/setup/router.rsc&quot;; /import majal.rsc
                      </div>
                      <div className="flex flex-wrap gap-2 text-[11px] text-admin-text-muted">
                        <span>Starlink ✓</span>
                        <span>·</span>
                        <span>Fiber ✓</span>
                        <span>·</span>
                        <span>MTN / Airtel 4G/5G ✓</span>
                      </div>
                    </div>
                  )}

                  {index === 1 && (
                    <div className="space-y-3">
                      <div className="flex items-center justify-between p-3.5 rounded-control bg-admin-canvas border border-admin-border text-[13px]">
                        <span className="text-admin-text-secondary">Customer pays</span>
                        <span className="font-mono font-semibold text-admin-text">₦2,500</span>
                      </div>
                      <div className="flex items-center justify-between p-3.5 rounded-control bg-admin-canvas border border-admin-border text-[13px]">
                        <span className="text-admin-text-secondary">Majal commission</span>
                        <span className="font-mono text-admin-accent">₦0 (0%)</span>
                      </div>
                      <div className="flex items-center justify-between p-3.5 rounded-control bg-admin-accent-bg/40 border border-admin-accent/40 text-[13px]">
                        <span className="text-admin-text">Settled to your Paystack / Bachs.io</span>
                        <span className="font-mono font-semibold text-admin-text">₦2,500</span>
                      </div>
                    </div>
                  )}

                  {index === 2 && (
                    <div className="space-y-4">
                      <div className="p-4 rounded-control bg-admin-canvas border border-admin-border flex items-center justify-between">
                        <div className="flex items-center gap-2.5">
                          <ShieldCheck className="w-4 h-4 text-admin-accent" />
                          <div>
                            <div className="text-[13px] font-medium text-admin-text">
                              Anti-Share · Block A Router
                            </div>
                            <div className="text-[11px] text-admin-text-muted">
                              {antiShareOn
                                ? 'Locked to 1 device · hotspot sharing blocked'
                                : 'Off · customers can share connection'}
                            </div>
                          </div>
                        </div>
                        <button
                          type="button"
                          tabIndex={activeCap === 2 ? 0 : -1}
                          onClick={() => setAntiShareOn((v) => !v)}
                          className={`w-10 h-5 rounded-full p-0.5 transition-colors ${SMOOTH} ${
                            antiShareOn
                              ? 'bg-admin-accent'
                              : 'bg-admin-control border border-admin-border'
                          }`}
                          aria-label="Toggle Anti-Share"
                        >
                          <span
                            className={`block w-4 h-4 rounded-full bg-white transition-transform ${SMOOTH} ${
                              antiShareOn ? 'translate-x-5' : 'translate-x-0'
                            }`}
                          />
                        </button>
                      </div>
                      <div className="text-[12px] text-admin-text-secondary">
                        Includes optional 10-minute free trial (once per day per device).
                      </div>
                    </div>
                  )}

                  {index === 3 && (
                    <div className="p-4 rounded-control bg-admin-canvas border border-admin-border space-y-3">
                      <div className="flex items-center gap-2.5">
                        <div className="w-8 h-8 rounded-control bg-admin-accent/20 border border-admin-accent/40 flex items-center justify-center">
                          <Wifi className="w-4 h-4 text-admin-accent" />
                        </div>
                        <div>
                          <div className="text-[13px] font-semibold text-admin-text">
                            Greenview Hostel WiFi
                          </div>
                          <div className="text-[11px] text-admin-text-muted">
                            Support: 0803 000 1234
                          </div>
                        </div>
                      </div>
                      <div className="text-[12px] text-admin-text-secondary">
                        Your business name, logo, and support contact shown directly on the login screen.
                      </div>
                    </div>
                  )}
                </div>
              ))}
            </div>

            <div className="text-[12px] text-admin-text-muted border-t border-admin-border pt-3">
              {feature.description}
            </div>
          </div>
        </div>
      </div>
    </section>
  )
}

const PricingSection: React.FC = () => {
  const items = LANDING_COPY.pricing.features
  const [index, setIndex] = useState<number>(0)
  const [instant, setInstant] = useState<boolean>(false)
  const [paused, setPaused] = useState<boolean>(false)

  useEffect(() => {
    if (paused) return
    const timer = window.setInterval(() => {
      setInstant(false)
      setIndex((prev) => prev + 1)
    }, 2600)
    return () => window.clearInterval(timer)
  }, [paused])

  useEffect(() => {
    if (index < items.length) return
    const resetTimer = window.setTimeout(() => {
      setInstant(true)
      setIndex(0)
    }, 700)
    return () => window.clearTimeout(resetTimer)
  }, [index, items.length])

  const activeDot = index % items.length

  return (
    <section id="pricing" className="border-b border-admin-border">
      <div className="max-w-4xl mx-auto px-6 py-20 sm:py-28 text-center space-y-7">
        <div className="text-[11px] font-mono uppercase tracking-[0.08em] text-admin-text-muted">
          {LANDING_COPY.pricing.eyebrow}
        </div>

        <h2 className="font-display text-4xl sm:text-[52px] font-semibold tracking-[-0.03em] leading-[1.06] text-admin-text">
          ₦8,000/month.
          <br />
          <span className="text-admin-text-secondary">0% of your WiFi sales.</span>
        </h2>

        <p className="text-[15px] leading-relaxed text-admin-text-secondary max-w-xl mx-auto">
          {LANDING_COPY.pricing.description}
        </p>

        <div
          className="max-w-md mx-auto pt-1 space-y-3"
          onMouseEnter={() => setPaused(true)}
          onMouseLeave={() => setPaused(false)}
        >
          <div className="overflow-hidden [mask-image:linear-gradient(to_right,transparent,black_14%,black_86%,transparent)]">
            <div
              className={`flex ${
                instant ? 'transition-none' : `transition-transform duration-700 ${SMOOTH_EASE}`
              }`}
              style={{ transform: `translateX(-${index * 100}%)` }}
            >
              {[...items, items[0]].map((feature, idx) => (
                <div
                  key={`${feature}-${idx}`}
                  className="w-full shrink-0 py-1 font-display text-[15px] font-medium text-admin-text tracking-[-0.01em]"
                >
                  {feature}
                </div>
              ))}
            </div>
          </div>

          <div className="flex items-center justify-center gap-1.5">
            {items.map((feature, dotIdx) => (
              <button
                key={feature}
                type="button"
                aria-label={feature}
                onClick={() => {
                  setInstant(false)
                  setIndex(dotIdx)
                }}
                className={`h-1 rounded-full transition-all duration-500 ${SMOOTH_EASE} ${
                  activeDot === dotIdx ? 'w-5 bg-admin-accent' : 'w-1.5 bg-admin-border-strong'
                }`}
              />
            ))}
          </div>
        </div>

        <div className="pt-3">
          <Link
            to="/signup"
            className="inline-flex items-center gap-2 h-11 px-6 rounded-control bg-admin-accent text-admin-accent-on text-[14px] font-medium hover:opacity-90 transition-opacity"
          >
            <span>{LANDING_COPY.primaryCta}</span>
            <ArrowRight className="w-4 h-4" />
          </Link>
        </div>
      </div>
    </section>
  )
}

const FaqSection: React.FC = () => {
  const [openFaq, setOpenFaq] = useState<number | null>(0)

  return (
    <section id="faq" className="py-16 sm:py-20">
      <div className="max-w-3xl mx-auto px-6 space-y-8">
        <div className="space-y-2">
          <div className="text-[11px] font-mono uppercase tracking-[0.06em] text-admin-text-muted">
            Questions
          </div>
          <h2 className="font-display text-2xl font-semibold tracking-[-0.02em] text-admin-text">
            Common questions before you start.
          </h2>
        </div>

        <div className="divide-y divide-admin-border border-y border-admin-border">
          {LANDING_COPY.faqs.map((item, index) => {
            const isOpen = openFaq === index
            return (
              <div key={item.q}>
                <button
                  type="button"
                  aria-expanded={isOpen}
                  onClick={() => setOpenFaq(isOpen ? null : index)}
                  className="w-full py-4 flex items-center justify-between gap-4 text-left"
                >
                  <span className="text-[14px] font-medium text-admin-text">{item.q}</span>
                  <ChevronDown
                    className={`w-4 h-4 shrink-0 transition-transform ${SMOOTH} ${
                      isOpen ? 'rotate-180 text-admin-text' : 'text-admin-text-muted'
                    }`}
                  />
                </button>
                <Collapsible open={isOpen}>
                  <p className="pb-4 text-[13px] leading-relaxed text-admin-text-secondary pr-8">
                    {item.a}
                  </p>
                </Collapsible>
              </div>
            )
          })}
        </div>
      </div>
    </section>
  )
}

const LandingPage: React.FC = () => {
  useEffect(() => {
    document.documentElement.classList.add('admin-scrollbar')
    return () => {
      document.documentElement.classList.remove('admin-scrollbar')
    }
  }, [])

  return (
    <div className="admin-shell min-h-screen bg-admin-canvas text-admin-text antialiased flex flex-col">
      <header className="border-b border-admin-border bg-admin-canvas/95 sticky top-0 z-30 backdrop-blur-sm">
        <div className="max-w-5xl mx-auto px-6 h-14 flex items-center justify-between gap-4">
          <MajalLogo />

          <nav className="flex items-center gap-4">
            <a
              href="#how-it-works"
              className="hidden md:inline-block text-[13px] text-admin-text-secondary hover:text-admin-text transition-colors"
            >
              How it works
            </a>
            <a
              href="#capabilities"
              className="hidden sm:inline-block text-[13px] text-admin-text-secondary hover:text-admin-text transition-colors"
            >
              Capabilities
            </a>
            <a
              href="#pricing"
              className="hidden sm:inline-block text-[13px] text-admin-text-secondary hover:text-admin-text transition-colors"
            >
              Pricing
            </a>
            <a
              href="#faq"
              className="hidden md:inline-block text-[13px] text-admin-text-secondary hover:text-admin-text transition-colors"
            >
              FAQ
            </a>
            <Link
              to="/admin/login"
              className="px-3 py-1.5 rounded-control bg-admin-control border border-admin-border text-[13px] font-medium text-admin-text hover:border-admin-border-strong transition-colors"
            >
              {LANDING_COPY.secondaryCta}
            </Link>
            <Link
              to="/signup"
              className="px-3.5 py-1.5 rounded-control bg-admin-accent text-admin-accent-on text-[13px] font-medium hover:opacity-90 transition-opacity"
            >
              {LANDING_COPY.primaryCta}
            </Link>
          </nav>
        </div>
      </header>

      <main className="flex-1">
        <HeroSection />
        <HowItWorksSection />
        <CapabilitiesSection />
        <PricingSection />
        <FaqSection />
      </main>

      <footer className="border-t border-admin-border bg-admin-canvas py-6">
        <div className="max-w-5xl mx-auto px-6 flex flex-col sm:flex-row items-center justify-between gap-4 text-xs text-admin-text-muted">
          <span>Majal WiFi — Self-Serve WiFi Billing for Nigerian Operators</span>
          <div className="flex items-center gap-4">
            <Link to="/admin/login" className="hover:text-admin-text transition-colors">
              {LANDING_COPY.secondaryCta}
            </Link>
            <Link to="/signup" className="hover:text-admin-text transition-colors">
              {LANDING_COPY.primaryCta}
            </Link>
          </div>
        </div>
      </footer>
    </div>
  )
}

export default LandingPage
