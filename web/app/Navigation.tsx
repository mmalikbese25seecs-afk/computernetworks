import type {ReactNode} from 'react'

/** Full page links keep the static tour and the exported Next pages usable offline.
 * Keep labels and order aligned with #mast in public/index.html. */
export function Navigation({active,children}:{active:'mission'|'network',children?:ReactNode}) {
  return <nav className="siteNav" aria-label="Main">
    <div className="wrap">
      <a className="brand" href="/#overview" aria-label="SeaLink overview"><svg viewBox="0 0 52 42" aria-hidden="true" fill="currentColor"><path d="M1 17C11 17 13 4 23 4c9 0 12 10 19 10 4.5 0 7.5-2.1 10-5.3C50.2 15 46 20 39 20c-9.2 0-12.2-9-19.3-9C13.6 11 8.8 19 1 17Z"/><path d="M0 26c9.5 0 13-11.5 21.2-11.5 8.6 0 11.7 9.2 20.5 9.2 4.8 0 7.5-2.5 10.3-5.3-2.2 6.7-7 11.3-14.4 11.3-9 0-12.3-8.3-18.4-8.3C11 21.4 7.8 29 0 26Z"/><path d="M2 34.5c7.2 0 11.6-9.4 18.3-9.4 7.4 0 11.4 8 19.3 8 3.6 0 6.6-1.5 9.4-3.5C46.1 35.7 41 39 35 39c-8.2 0-11.5-7.2-17.8-7.2-5.6 0-9.5 5.5-15.2 2.7Z"/></svg>SeaLink</a>
      <div className="destinations">
        <a href="/#overview">Home</a>
        <a href="/#pipeline">Pipeline</a>
        <a href="/#lab">Photo lab</a>
        <a href="/mission/" aria-current={active==='mission'?'page':undefined}>Mission<span> control</span></a>
        <a href="/network/" aria-current={active==='network'?'page':undefined}>Network</a>
      </div>
      <div className="navlinks">{children}</div>
    </div>
  </nav>
}
