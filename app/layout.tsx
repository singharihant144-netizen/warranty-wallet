import type { Metadata } from 'next';
import './globals.css';
export const metadata:Metadata={title:'Warranty Wallet | Every purchase, protected.',description:'Keep your receipts, warranties and guarantees together. Track coverage, organise documents and prepare for claims. Free, with no product limits.',icons:{icon:'/favicon.svg'}};
export default function RootLayout({children}:{children:React.ReactNode}){return <html lang="en"><body>{children}</body></html>;}
