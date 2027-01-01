import { useEffect } from 'react';
import { Link, useLocation } from 'react-router';
import text from '../../../../docs/duty-handbook.md';
import { Page } from '../ui';

const html = { __html: text };

// MOMO-US-504. What to do about a case, a complaint or a notice. `alone` is for whoever is not logged in.
export function Handbook({ alone }: { alone?: boolean }) {
  const { hash } = useLocation();
  // The browser looks for the heading before the page is there.
  useEffect(() => {
    let name = '';
    try {
      name = decodeURIComponent(hash.slice(1));
    } catch {
      // A chat program cut the link in the middle of a character. The page starts at its top.
    }
    document.getElementById(name)?.scrollIntoView();
  }, [hash]);
  return (
    <Page title="值班手册" intro={alone && <Link to="/">回到后台</Link>}>
      <article className="handbook" dangerouslySetInnerHTML={html} />
    </Page>
  );
}
