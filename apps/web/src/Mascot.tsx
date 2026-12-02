export function Mascot({ small = false }: { small?: boolean }) {
  return (
    <svg
      className={small ? "mascot small" : "mascot"}
      viewBox="0 0 240 190"
      fill="none"
      aria-label="Caloriee bunny enjoying a bowl"
      role="img"
    >
      <defs>
        <linearGradient
          id="bunny"
          x1="83"
          y1="60"
          x2="155"
          y2="170"
          gradientUnits="userSpaceOnUse"
        >
          <stop stopColor="white" />
          <stop offset="1" stopColor="#e7d7ff" />
        </linearGradient>
        <linearGradient
          id="bowl"
          x1="60"
          y1="133"
          x2="113"
          y2="179"
          gradientUnits="userSpaceOnUse"
        >
          <stop stopColor="#f9f5ff" />
          <stop offset="1" stopColor="#b99aef" />
        </linearGradient>
      </defs>
      <ellipse cx="126" cy="178" rx="77" ry="7" fill="#9b70dd" opacity=".12" />
      <path
        d="M84 77C66 42 79 17 98 22c14 3 14 22 12 35 16-36 40-47 51-34 9 11 0 35-7 47 32 21 47 56 30 83-14 23-70 25-99 10-36-19-38-61-1-86Z"
        fill="url(#bunny)"
        stroke="#9864dc"
        strokeWidth="3.5"
        strokeLinejoin="round"
      />
      <path
        d="M90 52c-6-18-4-24 3-22 6 2 6 13 5 19M128 52c10-18 19-23 23-19 4 6-4 18-10 25"
        stroke="#e7ccfb"
        strokeWidth="8"
        strokeLinecap="round"
      />
      <ellipse cx="88" cy="117" rx="13" ry="7" fill="#edb7ed" opacity=".6" />
      <ellipse cx="157" cy="119" rx="12" ry="7" fill="#edb7ed" opacity=".6" />
      <path
        d="M94 105q8-12 16 0M139 107q8-12 16 0M117 116q5 8 10 0"
        stroke="#61368f"
        strokeWidth="4.5"
        strokeLinecap="round"
      />
      <path
        d="M165 136q-4 14-19 11"
        stroke="#9864dc"
        strokeWidth="3.5"
        strokeLinecap="round"
      />
      <path
        d="M56 135q11-9 20 2"
        stroke="#9864dc"
        strokeWidth="3.5"
        strokeLinecap="round"
      />
      <path
        d="M50 139h79c-2 21-17 34-39 34s-38-12-40-34Z"
        fill="url(#bowl)"
        stroke="#9864dc"
        strokeWidth="3"
      />
      <ellipse
        cx="90"
        cy="138"
        rx="39"
        ry="9"
        fill="#f8edff"
        stroke="#9864dc"
        strokeWidth="3"
      />
      <path
        d="M61 137c0-10 13-19 18-10 3-17 20-18 23-1 9-10 20-2 18 10"
        fill="#ffd279"
        stroke="#ecb14b"
        strokeWidth="2.5"
      />
      <path
        d="m55 119-14-23"
        stroke="#aa82d7"
        strokeWidth="5"
        strokeLinecap="round"
      />
      <ellipse
        cx="38"
        cy="90"
        rx="6"
        ry="10"
        transform="rotate(-30 38 90)"
        fill="#c6ace7"
      />
      <path
        d="m40 55-8-7m16-7-3-10m-17 37-10-2"
        stroke="#ffbf6b"
        strokeWidth="4"
        strokeLinecap="round"
      />
      <path d="m195 73 3-9 3 9 9 3-9 3-3 9-3-9-9-3Z" fill="#ae87e8" />
      <circle cx="191" cy="129" r="3" fill="#c8b3eb" />
    </svg>
  );
}
