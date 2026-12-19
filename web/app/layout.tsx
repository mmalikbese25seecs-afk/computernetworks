import './styles.css'

export const metadata = {
  title:'SeaLink · Maritime search and rescue',
  description:'Send maritime photos over WebRTC and compare two live YOLO detectors.'
}

export default function Root({children}:{children:React.ReactNode}) {
  return <html lang="en"><body>{children}</body></html>
}
