import { memo } from 'react'

// Evergreen silhouettes along both banks, with fixed spacing so rerenders never change the scene.
function forest(
  x: number,
  y: number,
  width: number,
  slope: number,
  color: string,
  h: number,
  n: number,
) {
  return (
    <g fill={color}>
      {Array.from({ length: n }, (_, i) => {
        const t = i / n,
          scale = h * (0.46 + 0.54 * Math.sin(i * 43 + 12) ** 2) * (1 + t * 0.45)
        return (
          <use
            key={i}
            href="#fir"
            transform={
              'translate(' + (x + width * t) + ' ' + (y + slope * t) + ') scale(' + scale / 100 + ')'
            }
          />
        )
      })}
    </g>
  )
}

export const Landscape = memo(function Landscape() {
  return (
    <svg
      className="landscape"
      aria-hidden="true"
      viewBox="0 0 1200 280"
      preserveAspectRatio="xMaxYMid slice"
    >
      <defs>
        <linearGradient id="sky" x2="0.2" y2="1">
          <stop stopColor="#428b91" />
          <stop offset=".49" stopColor="#f4d8a0" />
          <stop offset=".8" stopColor="#f99c67" />
        </linearGradient>
        <linearGradient id="water" x2=".24" y2="1">
          <stop stopColor="#ffdd97" />
          <stop offset=".18" stopColor="#a4e7cf" />
          <stop offset=".64" stopColor="#48bbaf" />
          <stop offset="1" stopColor="#208a92" />
        </linearGradient>
        <linearGradient id="shade">
          <stop stopColor="#103c42" />
          <stop offset=".27" stopColor="#103c42" />
          <stop offset=".42" stopColor="#103c42" stopOpacity=".96" />
          <stop offset=".65" stopColor="#103c42" stopOpacity="0" />
        </linearGradient>
        <path
          id="fir"
          d="M-2 0v-13l-24 4 14-18-10 2 12-19-8 3 11-20-6 2 8-19-4 3L0-100 8-76 5-78l8 21-7-4 12 23-9-6 12 21-10-5L26-9 2-13V0Z"
        />
        <path id="gull" d="M0 2q6-4 12 3 5-9 14-8-9 2-13 12Q7 1 0 2" />
      </defs>
      <path fill="url(#sky)" d="M0 0H1200V280H0z" />
      <circle cx="928" cy="87" r="83" fill="#ffdfae" opacity=".14" />
      <circle cx="928" cy="87" r="58" fill="#ffe3ae" opacity=".26" />
      <circle cx="928" cy="87" r="38" fill="#fff0bd" />
      <g fill="#ffe3aa" opacity=".56">
        <path d="M653 63q55-8 90-5l48 1 78 4-112-1-55 3Z" />
        <path d="m966 42 120-6-43 4 60 3-97 2Z" />
        <path d="m780 85 95-3 62 3-111 2Z" />
      </g>
      <g fill="#204748">
        <use href="#gull" transform="translate(817 38) scale(.73) rotate(-8)" />
        <use href="#gull" transform="translate(849 23) scale(.5) rotate(6)" />
        <use href="#gull" transform="translate(855 48) scale(.4) rotate(8)" />
      </g>
      <path
        fill="#92ada0"
        d="M527 117 707 34l56 46 21-6 38 27 37-21 23 11 34 16 80-44 17 6 36-21 87 64 76-11v118H490Z"
      />
      <path
        fill="#f2d3a3"
        d="m672 68 35-34 56 46-42-21 8 16-28-25-26 31Zm296 11 28-16 17 6 36-21 36 27-37-15-14 11-10-1-33 19 6-16Z"
      />
      <path
        fill="#5a9390"
        d="m373 17 237-37 101 92 36 9 47 28 26 1 46 16 47-9 61-21 14 2 56-24 71-19 90-50v170H395Z"
      />
      <path
        fill="#367975"
        d="M500 22Q707 102 833 123L940 151H391ZM1200-8l-99 61-39 31-68 28-97 25 303 9Z"
      />
      <path
        fill="#256869"
        d="M530 50 706 120l145 17 39 15H447ZM1200 53l-132 52q-51 18-154 33l-43 6 329 30Z"
      />
      {forest(961, 137, 250, -48, '#256869', 19, 74)}
      <path fill="#205b59" d="M480 105 715 129q66 23 196 9 118-12 289-9v151H472Z" />
      <path
        fill="url(#water)"
        d="M836 138h89c-36 3-100 11-56 13 54 3 184-6 183 10-2 22-285 18-290 43-7 25 414-4 426 76H674c34-39 171-39 196-50-19-10-182 3-180-25 2-32 296-35 300-43 2-6-113 0-148-9q-25-6 49-13Z"
      />
      <g fill="#ffedb7" opacity=".75">
        <path d="m849 158 106-3 54 3-33 1-36-1ZM797 189l89-13 63-3-94 11ZM734 202l52-12 26-2-44 7Z" />
        <path d="m822 216 136 4-77-7-96 2ZM938 235l98 5 49 8-83-9Z" />
      </g>
      {forest(839, 147, -234, -36, '#1b5552', 24, 55)}
      <path fill="#164f4e" d="M0 0H513Q672 141 844 149L637 210 899 236 776 280H0Z" />
      {forest(985, 158, 226, -24, '#184d48', 41, 39)}
      <path fill="#144f4d" d="M1200 116q-121 38-221 38 194 11-108 38l-90 12q329 5 419 76Z" />
      {forest(871, 202, 352, -45, '#103c3d', 56, 46)}
      <path fill="#103c3d" d="M1200 134 927 196l-94 11q277 5 337 73h30Z" />
      {forest(793, 155, -287, -24, '#123f41', 65, 36)}
      <path fill="#0d3439" d="M0 85q537-12 749 94-104 21 37 52-62 20-130 49H0Z" />
      {forest(720, 217, -189, -7, '#0d3439', 108, 20)}
      {forest(1070, 224, 139, -27, '#0a3035', 110, 12)}
      <path fill="#0a3035" d="M975 216q170-1 225-61v125h-81q-23-42-144-64Z" />
      <use href="#fir" fill="#092c32" transform="translate(1167 217) scale(2.04)" />
      <use href="#fir" fill="#0d3439" transform="translate(605 210) scale(2.1)" />
      <path fill="url(#shade)" d="M0 0H1200V280H0z" />
    </svg>
  )
})
