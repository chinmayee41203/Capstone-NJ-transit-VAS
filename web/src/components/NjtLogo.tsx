// NJ Transit's "NJ" symbol (redrawn from the NJ Transit graphics standards manual; Wikimedia Commons, NJT_NJ_Symbol.svg).
// Drawn in currentColor so it follows the theme.
export function NjtLogo({ className }: { className?: string }) {
  return (
    <svg viewBox="0 0 650 650" className={className} fill="currentColor" role="img" aria-label="NJ Transit logo">
      <path d="m375 25v362.13h-4e-3c-0.0342 3.2878-2.7082 5.9355-5.9961 5.9375-2.009-2e-3 -3.8837-1.0094-4.9941-2.6836h-2e-3l-4e-3 2e-3 -0.0488-0.0762-212.82-321.46c-12.728-19.248-34.258-30.832-57.334-30.85-37.997-4.59e-4 -68.799 30.802-68.799 68.799v499.2h100v-395.53l166.61 251.72 0.0625-0.0176c18.503 27.968 49.792 44.799 83.326 44.824 55.228 0 100-44.772 100-100v-382zm-11.049 365.31c-242.63 173.13-121.32 86.564 0 0z" />
      <path d="m493 25v382c0 65.17-52.83 118-118 118-42.127-0.0612-81.026-22.576-102.06-59.074-41.065-60.693-122.94-185.07-122.94-185.07v172.43l36.207 62.711 0.17774-0.0859c38.888 67.427 110.78 109 188.62 109.09 120.4 0 218-97.602 218-218v-382z" />
    </svg>
  )
}
