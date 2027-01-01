import { useEffect } from 'react';
import { useLocation } from 'react-router';
import text from '../../../../docs/duty-handbook.md';
import { Page } from '../ui';

const html = { __html: text };

// MOMO-US-504. What to do about a case, a complaint or a notice.
export function Handbook() {
  const { hash } = useLocation();
  // The browser looks for the heading before the page is there.
  useEffect(() => {
    document.getElementById(decodeURIComponent(hash.slice(1)))?.scrollIntoView();
  }, [hash]);
  return (
    <Page title="值班手册">
      <article className="handbook" dangerouslySetInnerHTML={html} />
    </Page>
  );
}
