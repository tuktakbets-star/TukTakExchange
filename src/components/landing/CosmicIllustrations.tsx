import React from 'react';

export function HeaderLogoTMark({ className = 'w-9 h-9' }: { className?: string }) {
  return (
    <svg viewBox="0 0 64 64" fill="none" className={className} aria-hidden="true">
      <defs>
        <linearGradient id="tLogoGrad" x1="10" y1="10" x2="54" y2="54" gradientUnits="userSpaceOnUse">
          <stop offset="0%" stopColor="#67e8f9" />
          <stop offset="45%" stopColor="#38bdf8" />
          <stop offset="100%" stopColor="#a855f7" />
        </linearGradient>
        <radialGradient id="tLogoHalo" cx="50%" cy="50%" r="50%">
          <stop offset="0%" stopColor="#38bdf8" stopOpacity="0.45" />
          <stop offset="70%" stopColor="#8b5cf6" stopOpacity="0.18" />
          <stop offset="100%" stopColor="#020617" stopOpacity="0" />
        </radialGradient>
        <filter id="tGlow" x="-25%" y="-25%" width="150%" height="150%">
          <feGaussianBlur stdDeviation="2.5" result="blur" />
          <feMerge>
            <feMergeNode in="blur" />
            <feMergeNode in="SourceGraphic" />
          </feMerge>
        </filter>
      </defs>
      <circle cx="32" cy="32" r="29" fill="url(#tLogoHalo)" />
      <circle cx="32" cy="32" r="27" stroke="url(#tLogoGrad)" strokeWidth="1.6" strokeOpacity="0.65" />
      <path
        d="M16 20C23 17 41 17 48 20L45 26C39 24.5 35 24.5 35 24.5L31 48L24.5 46L28.5 24.5C24 24.5 19.5 25.5 16 26.5V20Z"
        fill="url(#tLogoGrad)"
        filter="url(#tGlow)"
      />
    </svg>
  );
}

export function FlagBadgeSvg({ code, className = 'w-8 h-5' }: { code: string; className?: string }) {
  switch (code) {
    case 'BDT':
      return (
        <svg viewBox="0 0 36 24" className={`${className} rounded-[4px] shadow-[0_2px_10px_rgba(0,0,0,0.45)]`} aria-hidden="true">
          <rect width="36" height="24" rx="3" fill="#006A4E" />
          <circle cx="16.5" cy="12" r="6.5" fill="#F42A41" />
          <rect width="36" height="12" rx="3" fill="white" fillOpacity="0.08" />
        </svg>
      );
    case 'INR':
      return (
        <svg viewBox="0 0 36 24" className={`${className} rounded-[4px] shadow-[0_2px_10px_rgba(0,0,0,0.45)] overflow-hidden`} aria-hidden="true">
          <rect width="36" height="8" fill="#FF9933" />
          <rect y="8" width="36" height="8" fill="#FFFFFF" />
          <rect y="16" width="36" height="8" fill="#138808" />
          <circle cx="18" cy="12" r="2.8" stroke="#000080" strokeWidth="1" fill="none" />
          <circle cx="18" cy="12" r="0.8" fill="#000080" />
        </svg>
      );
    case 'PKR':
      return (
        <svg viewBox="0 0 36 24" className={`${className} rounded-[4px] shadow-[0_2px_10px_rgba(0,0,0,0.45)] overflow-hidden`} aria-hidden="true">
          <rect width="36" height="24" rx="3" fill="#01411C" />
          <rect width="9" height="24" fill="#FFFFFF" />
          <circle cx="22.5" cy="12" r="5.5" fill="#FFFFFF" />
          <circle cx="24.3" cy="10.8" r="4.6" fill="#01411C" />
          <polygon points="25.5,7.5 26.3,9.8 28.6,9.8 26.7,11.1 27.4,13.4 25.5,12 23.6,13.4 24.3,11.1 22.4,9.8 24.7,9.8" fill="#FFFFFF" />
        </svg>
      );
    case 'NPR':
      return (
        <svg viewBox="0 0 36 24" className={`${className} rounded-[4px] shadow-[0_2px_10px_rgba(0,0,0,0.45)]`} aria-hidden="true">
          <rect width="36" height="24" rx="3" fill="#0B132B" />
          <path d="M11 2L25 11.5H15.5L26 22H11V2Z" fill="#DC143C" stroke="#1d4ed8" strokeWidth="1.4" />
          <circle cx="15" cy="8.5" r="1.4" fill="#FFFFFF" />
          <circle cx="15" cy="17" r="1.8" fill="#FFFFFF" />
        </svg>
      );
    default:
      return (
        <svg viewBox="0 0 36 24" className={`${className} rounded-[4px]`} aria-hidden="true">
          <rect width="36" height="24" rx="3" fill="#1E3A8A" />
        </svg>
      );
  }
}

export function WorldDotsSvg() {
  return (
    <svg
      viewBox="0 0 600 180"
      className="pointer-events-none absolute inset-0 h-full w-full opacity-25"
      preserveAspectRatio="xMidYMid slice"
      aria-hidden="true"
    >
      <defs>
        <pattern id="worldDotPat" x="0" y="0" width="10" height="10" patternUnits="userSpaceOnUse">
          <circle cx="2" cy="2" r="1.15" fill="#67e8f9" />
        </pattern>
        <radialGradient id="worldMaskGrad" cx="50%" cy="55%" r="55%">
          <stop offset="0%" stopColor="white" stopOpacity="0.9" />
          <stop offset="100%" stopColor="white" stopOpacity="0.05" />
        </radialGradient>
        <mask id="worldDotsMask">
          <rect width="600" height="180" fill="url(#worldMaskGrad)" />
        </mask>
      </defs>
      <rect width="600" height="180" fill="url(#worldDotPat)" mask="url(#worldDotsMask)" />
    </svg>
  );
}

export function ServiceSecurityIcon({ className = 'w-10 h-10' }: { className?: string }) {
  return (
    <svg viewBox="0 0 56 56" fill="none" className={className} aria-hidden="true">
      <defs>
        <radialGradient id="secOrbGlow" cx="50%" cy="50%" r="50%">
          <stop offset="0%" stopColor="#22d3ee" stopOpacity="0.6" />
          <stop offset="100%" stopColor="#22d3ee" stopOpacity="0" />
        </radialGradient>
        <linearGradient id="secBody" x1="12" y1="8" x2="44" y2="48" gradientUnits="userSpaceOnUse">
          <stop offset="0%" stopColor="#67e8f9" />
          <stop offset="45%" stopColor="#0ea5e9" />
          <stop offset="100%" stopColor="#1d4ed8" />
        </linearGradient>
        <linearGradient id="secInner" x1="18" y1="14" x2="38" y2="44" gradientUnits="userSpaceOnUse">
          <stop offset="0%" stopColor="#bae6fd" stopOpacity="0.45" />
          <stop offset="100%" stopColor="#1e3a8a" stopOpacity="0.7" />
        </linearGradient>
      </defs>
      <circle cx="28" cy="28" r="26" fill="url(#secOrbGlow)" />
      <path
        d="M28 7L10 14.5V26.5C10 37.5 17.7 47.4 28 50.5C38.3 47.4 46 37.5 46 26.5V14.5L28 7Z"
        fill="url(#secBody)"
        stroke="#bae6fd"
        strokeWidth="1.8"
      />
      <path
        d="M28 11.5L14 17.3V26.5C14 35.3 20.1 43.3 28 46C35.9 43.3 42 35.3 42 26.5V17.3L28 11.5Z"
        fill="url(#secInner)"
      />
      <rect x="20.5" y="25" width="15" height="12" rx="3" fill="#f0f9ff" />
      <path d="M23.5 25V21.5C23.5 19 25.5 17 28 17C30.5 17 32.5 19 32.5 21.5V25" stroke="#f0f9ff" strokeWidth="2.6" strokeLinecap="round" />
      <circle cx="28" cy="31" r="1.8" fill="#0284c7" />
    </svg>
  );
}

export function ServiceBoltIcon({ className = 'w-10 h-10' }: { className?: string }) {
  return (
    <svg viewBox="0 0 56 56" fill="none" className={className} aria-hidden="true">
      <defs>
        <radialGradient id="boltOrbGlow" cx="50%" cy="50%" r="50%">
          <stop offset="0%" stopColor="#facc15" stopOpacity="0.55" />
          <stop offset="100%" stopColor="#facc15" stopOpacity="0" />
        </radialGradient>
        <linearGradient id="boltBody" x1="16" y1="6" x2="40" y2="50" gradientUnits="userSpaceOnUse">
          <stop offset="0%" stopColor="#fef9c3" />
          <stop offset="35%" stopColor="#fde047" />
          <stop offset="75%" stopColor="#f59e0b" />
          <stop offset="100%" stopColor="#d97706" />
        </linearGradient>
      </defs>
      <circle cx="28" cy="28" r="25" fill="url(#boltOrbGlow)" />
      <path
        d="M32 7L14 30.5H27L23 49L42 25.5H29L32 7Z"
        fill="url(#boltBody)"
        stroke="#fef08a"
        strokeWidth="1.6"
        strokeLinejoin="round"
      />
    </svg>
  );
}

export function ServiceGlobeIcon({ className = 'w-10 h-10' }: { className?: string }) {
  return (
    <svg viewBox="0 0 56 56" fill="none" className={className} aria-hidden="true">
      <defs>
        <radialGradient id="globeOrb" cx="38%" cy="32%" r="65%">
          <stop offset="0%" stopColor="#67e8f9" />
          <stop offset="55%" stopColor="#0284c7" stopOpacity="0.55" />
          <stop offset="100%" stopColor="#1e3a8a" stopOpacity="0.85" />
        </radialGradient>
        <radialGradient id="globeHalo" cx="50%" cy="50%" r="50%">
          <stop offset="0%" stopColor="#38bdf8" stopOpacity="0.55" />
          <stop offset="100%" stopColor="#38bdf8" stopOpacity="0" />
        </radialGradient>
      </defs>
      <circle cx="28" cy="28" r="26" fill="url(#globeHalo)" />
      <circle cx="28" cy="28" r="19" fill="url(#globeOrb)" stroke="#67e8f9" strokeWidth="2" />
      <ellipse cx="28" cy="28" rx="9.5" ry="19" stroke="#bae6fd" strokeWidth="1.8" />
      <path d="M9.5 28H46.5M12.5 19H43.5M12.5 37H43.5" stroke="#bae6fd" strokeWidth="1.7" strokeLinecap="round" />
    </svg>
  );
}

export function ServiceSupportIcon({ className = 'w-10 h-10' }: { className?: string }) {
  return (
    <svg viewBox="0 0 56 56" fill="none" className={className} aria-hidden="true">
      <defs>
        <radialGradient id="supHalo" cx="50%" cy="50%" r="50%">
          <stop offset="0%" stopColor="#38bdf8" stopOpacity="0.55" />
          <stop offset="100%" stopColor="#a855f7" stopOpacity="0" />
        </radialGradient>
        <linearGradient id="supGrad" x1="12" y1="10" x2="44" y2="46" gradientUnits="userSpaceOnUse">
          <stop offset="0%" stopColor="#67e8f9" />
          <stop offset="60%" stopColor="#38bdf8" />
          <stop offset="100%" stopColor="#c084fc" />
        </linearGradient>
      </defs>
      <circle cx="28" cy="28" r="26" fill="url(#supHalo)" />
      <path
        d="M14 29V25C14 17.3 20.3 11 28 11C35.7 11 42 17.3 42 25V29"
        stroke="url(#supGrad)"
        strokeWidth="3.2"
        strokeLinecap="round"
      />
      <rect x="10" y="25" width="7.5" height="14" rx="3.75" fill="url(#supGrad)" stroke="#e0f2fe" strokeWidth="1.2" />
      <rect x="38.5" y="25" width="7.5" height="14" rx="3.75" fill="url(#supGrad)" stroke="#e0f2fe" strokeWidth="1.2" />
      <path d="M42 39C42 43 37 45 30 45H26.5" stroke="#e879f9" strokeWidth="2.4" strokeLinecap="round" />
      <circle cx="25.5" cy="45" r="2.6" fill="#f0f9ff" />
    </svg>
  );
}

export function GlowingChartSvg({ className = 'w-12 h-12' }: { className?: string }) {
  return (
    <svg viewBox="0 0 64 64" fill="none" className={className} aria-hidden="true">
      <defs>
        <radialGradient id="chartHalo" cx="50%" cy="55%" r="50%">
          <stop offset="0%" stopColor="#a855f7" stopOpacity="0.65" />
          <stop offset="60%" stopColor="#38bdf8" stopOpacity="0.3" />
          <stop offset="100%" stopColor="#020617" stopOpacity="0" />
        </radialGradient>
        <linearGradient id="chartBarGrad" x1="0" y1="60" x2="60" y2="10" gradientUnits="userSpaceOnUse">
          <stop offset="0%" stopColor="#38bdf8" />
          <stop offset="50%" stopColor="#818cf8" />
          <stop offset="100%" stopColor="#e879f9" />
        </linearGradient>
      </defs>
      <circle cx="32" cy="34" r="29" fill="url(#chartHalo)" />
      <rect x="10" y="38" width="9" height="17" rx="2.5" fill="url(#chartBarGrad)" />
      <rect x="23" y="29" width="9" height="26" rx="2.5" fill="url(#chartBarGrad)" />
      <rect x="36" y="19" width="9" height="36" rx="2.5" fill="url(#chartBarGrad)" />
      <path d="M11 31L25 20L36 23L53 9M53 9H43M53 9V19" stroke="#67e8f9" strokeWidth="3.2" strokeLinecap="round" strokeLinejoin="round" />
    </svg>
  );
}

export function HeroPaperPlaneArcSvg({ className = '' }: { className?: string }) {
  return (
    <svg viewBox="0 0 260 220" fill="none" className={className} aria-hidden="true">
      <defs>
        <linearGradient id="planeTrail" x1="25" y1="195" x2="205" y2="55" gradientUnits="userSpaceOnUse">
          <stop offset="0%" stopColor="#38bdf8" stopOpacity="0" />
          <stop offset="45%" stopColor="#22d3ee" stopOpacity="0.7" />
          <stop offset="100%" stopColor="#e0f2fe" stopOpacity="0.98" />
        </linearGradient>
        <linearGradient id="planeBody" x1="165" y1="45" x2="225" y2="90" gradientUnits="userSpaceOnUse">
          <stop offset="0%" stopColor="#e0f2fe" />
          <stop offset="60%" stopColor="#38bdf8" />
          <stop offset="100%" stopColor="#0284c7" />
        </linearGradient>
        <filter id="planeGlow" x="-30%" y="-30%" width="160%" height="160%">
          <feGaussianBlur stdDeviation="3.5" result="blur" />
          <feMerge>
            <feMergeNode in="blur" />
            <feMergeNode in="SourceGraphic" />
          </feMerge>
        </filter>
      </defs>
      {/* Sweeping luminous trajectory */}
      <path
        d="M28 190 C70 165, 130 120, 185 68"
        stroke="url(#planeTrail)"
        strokeWidth="3.5"
        strokeLinecap="round"
        filter="url(#planeGlow)"
      />
      {/* Paper Airplane */}
      <g filter="url(#planeGlow)">
        <polygon points="168,66 226,48 188,92 181,77" fill="url(#planeBody)" stroke="#f0f9ff" strokeWidth="1.1" strokeLinejoin="round" />
        <polygon points="181,77 226,48 194,81" fill="#0ea5e9" />
      </g>
    </svg>
  );
}

export function HeroLandmarksHorizonSvg({ className = '' }: { className?: string }) {
  return (
    <svg viewBox="0 0 360 110" fill="none" className={className} aria-hidden="true">
      <defs>
        <linearGradient id="towerGlow" x1="0" y1="15" x2="0" y2="110" gradientUnits="userSpaceOnUse">
          <stop offset="0%" stopColor="#67e8f9" stopOpacity="0.95" />
          <stop offset="55%" stopColor="#3b82f6" stopOpacity="0.75" />
          <stop offset="100%" stopColor="#a855f7" stopOpacity="0.1" />
        </linearGradient>
        <linearGradient id="horizonFade" x1="0" y1="0" x2="360" y2="0" gradientUnits="userSpaceOnUse">
          <stop offset="0%" stopColor="white" stopOpacity="0" />
          <stop offset="20%" stopColor="white" stopOpacity="1" />
          <stop offset="80%" stopColor="white" stopOpacity="1" />
          <stop offset="100%" stopColor="white" stopOpacity="0" />
        </linearGradient>
        <mask id="landmarkMask">
          <rect width="360" height="110" fill="url(#horizonFade)" />
        </mask>
      </defs>
      <g mask="url(#landmarkMask)">
        {/* Left skyscrapers */}
        <path
          d="M24 108 V62 H42 V44 H54 V62 H66 V108 M76 108 V50 H92 V34 H96 V50 H110 V108"
          fill="#0b1f5e"
          fillOpacity="0.65"
          stroke="url(#towerGlow)"
          strokeWidth="1.2"
        />
        {/* Iconic Twin Towers */}
        <g stroke="url(#towerGlow)" strokeWidth="1.3">
          <path d="M124 108 L128 38 L134 18 L136 8 L138 18 L144 38 L148 108 Z" fill="#0e2a78" fillOpacity="0.75" />
          <path d="M156 108 L160 38 L166 18 L168 8 L170 18 L176 38 L180 108 Z" fill="#0e2a78" fillOpacity="0.75" />
          <rect x="145" y="56" width="14" height="5" fill="#67e8f9" fillOpacity="0.85" />
        </g>
        {/* Right Skyscrapers & Monument spire */}
        <path
          d="M266 108 V52 H286 V36 H298 V52 H308 V108 M316 108 V64 H324 V38 L328 24 L332 38 V64 H340 V108"
          fill="#1b1259"
          fillOpacity="0.68"
          stroke="url(#towerGlow)"
          strokeWidth="1.2"
        />
      </g>
    </svg>
  );
}
