import '@fontsource-variable/figtree/index.css';
import '@fontsource-variable/noto-sans-sc/index.css';
import '@fontsource/lxgw-wenkai/500.css';
import '@fontsource/lxgw-wenkai/700.css';
import { lazy, Suspense, useLayoutEffect } from 'react';
import { createRoot } from 'react-dom/client';
import { BrowserRouter, Route, Routes, useLocation } from 'react-router';
import { MomoProvider } from './chat/momo-context';
import { Footer, Header } from './frame';
import { Home } from './home/home';
import { Momo } from './pet/momo';
import './base.css';
import './style.css';

const Custom = lazy(() => import('./custom/custom'));

// A link to a part of the homepage has to work from the other page too.
function Arrive() {
  const { pathname, hash } = useLocation();
  useLayoutEffect(() => {
    const target = hash && document.getElementById(hash.slice(1));
    if (target) target.scrollIntoView();
    else window.scrollTo({ top: 0, behavior: 'instant' });
  }, [pathname, hash]);
  return null;
}

createRoot(document.getElementById('root')!).render(
  <BrowserRouter>
    <MomoProvider>
      <a className="skip" href="#main">
        跳到内容
      </a>
      <Header />
      <main id="main">
        <Suspense fallback={<div className="loading" />}>
          <Routes>
            <Route path="/custom" element={<Custom />} />
            <Route path="*" element={<Home />} />
          </Routes>
        </Suspense>
      </main>
      <Footer />
      <Momo />
      <Arrive />
    </MomoProvider>
  </BrowserRouter>
);
