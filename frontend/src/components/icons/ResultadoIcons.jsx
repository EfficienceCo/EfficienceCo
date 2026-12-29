function CirculoIcon({ children }) {
  return (
    <svg aria-hidden="true" viewBox="0 0 20 20" fill="none" className="h-4 w-4">
      <circle cx="10" cy="10" r="8.25" stroke="currentColor" strokeWidth="1.5" />
      {children}
    </svg>
  );
}

export function IconeSucesso() {
  return (
    <CirculoIcon>
      <path
        d="M6.75 10.25 9 12.5l4.5-4.5"
        stroke="currentColor"
        strokeWidth="1.5"
        strokeLinecap="round"
        strokeLinejoin="round"
      />
    </CirculoIcon>
  );
}

export function IconeFalha() {
  return (
    <CirculoIcon>
      <path d="m7 7 6 6M13 7l-6 6" stroke="currentColor" strokeWidth="1.5" strokeLinecap="round" />
    </CirculoIcon>
  );
}
