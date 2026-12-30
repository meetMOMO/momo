import './no-eval';
// The entry of the server build (MOMO-US-401): the real chat and a "page not found" screen. The dashboard, the
// labelling redirect and the developer header of main.tsx are not imported, so they are not in the bundle.
import { createRoot } from 'react-dom/client';
import { BrowserRouter, Route, Routes } from 'react-router';
// Before the chat, so its styles come after the shared ones as they do in the developer build.
import './style.css';
import Chat from './chat';
import { NotFound } from './not-found';

createRoot(document.getElementById('root')!).render(
  <BrowserRouter>
    <Routes>
      {['/', '/c', '/c/:thread'].map(path => (
        <Route key={path} path={path} element={<Chat />} />
      ))}
      <Route path="/pet" element={<Chat atPet />} />
      <Route path="*" element={<NotFound />} />
    </Routes>
  </BrowserRouter>
);
