// The Care & Us word mark of the website, for every page of the app.
import { APP } from '../config/app.js';

export default function Logo({ className = '' }) {
  return (
    <span className={`brand-logo ${className}`} dir="ltr">
      <svg viewBox="0 0 24 24" aria-hidden>
        <path d="M4 9c2.200 3.400 5 5 8 5s5.800-1.600 8-5c-2.600 1.500-5.300 2.200-8 2.200S6.600 10.500 4 9Z" fill="currentColor" />
      </svg>
      {APP.name}
    </span>
  );
}
