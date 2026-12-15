import './style.css';
import './security.css';
import './brand.css';
export const metadata = { title:'Kinlo — Relationships, remembered.', applicationName:'Kinlo', description:'Your customer conversations, commitments, and next steps. Relationships, remembered.' };
export default function Layout({children}) { return <html lang="en" data-scroll-behavior="smooth"><body>{children}</body></html>; }
