import Link from 'next/link'
export default function NotFound() { return <section className="card empty"><p>There is nothing at this address.</p><Link className="btn" href="/">Go to Overview</Link></section> }
