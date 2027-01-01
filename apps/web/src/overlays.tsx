import { useEffect, useRef, type ReactNode } from 'react';
import { CircleAlert, CircleCheck, Info, X } from 'lucide-react';
import { Dialog, DialogContent } from '@ui-sdk/react/dialog';
import {
  AlertDialog,
  AlertDialogClose,
  AlertDialogContent,
  AlertDialogDescription,
  AlertDialogTitle,
  createConfirm
} from '@ui-sdk/react/alert-dialog';
import { Toast, ToastAction, ToastClose, ToastDescription, ToastRegion, ToastTitle, toast } from '@ui-sdk/react/toast';
import { useUiLanguage } from './i18n';
import './overlays.css';

// What opens over the page, all from ui-sdk: windows, questions that need an answer first, and passing notices.
// What a form has to say about its own fields, and anything that stays true until it is fixed, stays on the page.

// A window over the page for as long as it is mounted. A press beside it keeps it open, because most of them hold
// something half written; `light` is for those that only show something. Nothing closes one that is `busy`.
export function Modal({
  className = '',
  light = false,
  busy = false,
  close,
  children,
  ...rest
}: {
  className?: string;
  light?: boolean;
  busy?: boolean;
  close: () => void;
  children: ReactNode;
  initialFocus?: 'content';
  'aria-label'?: string;
  'aria-labelledby'?: string;
  'aria-describedby'?: string;
}) {
  const language = useUiLanguage();
  return (
    <Dialog
      open
      dismissible={!busy}
      closeOnOutsidePress={light}
      onOpenChange={open => {
        if (!open) close();
      }}
    >
      <DialogContent className={`overlay ${className}`} lang={language} {...rest}>
        {children}
      </DialogContent>
    </Dialog>
  );
}

type Question = { title: string; text?: string; confirm: string; cancel: string; danger?: boolean };
// `await ask({...})` is true only when the person pressed the button that says so.
const question = createConfirm<Question>();
// Tied to who asks: a question nobody can act on any more, because its window closed or `about` changed, goes away as a
// "no".
export function useAsk(about?: string) {
  const asking = useRef<AbortController>(undefined);
  useEffect(() => {
    const controller = (asking.current = new AbortController());
    return () => controller.abort();
  }, [about]);
  return (payload: Question) => question(payload, { signal: asking.current?.signal });
}

const icons = { success: CircleCheck, error: CircleAlert, info: Info };
// One notice per sentence: the same thing failing twice shows once. A failure stays a little longer.
export const notify = {
  done: (title: string) => void toast.success(title, { id: title }),
  info: (title: string) => void toast.info(title, { id: title, duration: 8000 }),
  failed: (title: string) => void toast.error(title, { id: title, duration: 8000 })
};

// A notice that stands for something on the page: there for as long as this is mounted, never blocking the chat.
// `detail` is one line for each part. `corner` puts its way out in the corner, for one that has nothing to answer.
export function StandingNotice({
  id,
  text,
  detail,
  corner = false,
  close,
  action
}: {
  id: string;
  text: string;
  detail?: string;
  corner?: boolean;
  close: { label: string; run: () => void };
  action?: { label: string; run: () => void };
}) {
  const latest = useRef({ close, action });
  latest.current = { close, action };
  useEffect(() => {
    toast(text, {
      id,
      duration: Infinity,
      description: detail,
      data: corner ? { corner: close.label } : undefined,
      cancel: corner ? undefined : { label: close.label },
      ...(action ? { action: { label: action.label, onAction: () => latest.current.action?.run() } } : {}),
      // Pressed, swiped or Escape: all of them are the person putting it away. The page's own way is `imperative`.
      onDismiss: ({ reason }) => {
        if (reason !== 'imperative' && reason !== 'action') latest.current.close.run();
      }
    });
  }, [id, text, detail, corner, close.label, action?.label]);
  useEffect(() => () => void toast.dismiss(id), [id]);
  return null;
}

// Mounted once, beside the page and not in it.
export function Overlays() {
  const english = useUiLanguage() === 'en';
  return (
    <>
      <ToastRegion
        side="top"
        align="center"
        lang={english ? 'en' : 'zh-CN'}
        aria-label={english ? 'Notifications' : '通知'}
        pendingAnnouncement={english ? 'Working on it' : '正在处理'}
      >
        {notice => {
          const Icon = icons[notice.type as keyof typeof icons] ?? Info;
          return (
            <Toast>
              <Icon size={18} aria-hidden />
              <div>
                <ToastTitle />
                {typeof notice.description === 'string' && (
                  <ToastDescription>
                    {notice.description.split('\n').map(line => (
                      <span key={line}>{line}</span>
                    ))}
                  </ToastDescription>
                )}
                {(notice.action || notice.cancel) && (
                  <div>
                    <ToastAction className="btn primary" />
                    {notice.cancel && <ToastClose className="btn secondary">{notice.cancel.label}</ToastClose>}
                  </div>
                )}
              </div>
              {!notice.cancel && (
                <ToastClose
                  aria-label={
                    (notice.data as { corner: string } | undefined)?.corner ??
                    (english ? 'Close notification' : '关闭通知')
                  }
                >
                  <X size={15} />
                </ToastClose>
              )}
            </Toast>
          );
        }}
      </ToastRegion>
      <AlertDialog controller={question.controller}>
        <AlertDialogContent<Question> className="overlay overlay-question" lang={english ? 'en' : 'zh-CN'}>
          {({ payload }) => (
            <>
              <AlertDialogTitle>{payload?.title}</AlertDialogTitle>
              {payload?.text && <AlertDialogDescription>{payload.text}</AlertDialogDescription>}
              <div>
                <AlertDialogClose className="btn secondary">{payload?.cancel}</AlertDialogClose>
                <AlertDialogClose className={`btn primary ${payload?.danger ? 'danger' : ''}`} value="confirm">
                  {payload?.confirm}
                </AlertDialogClose>
              </div>
            </>
          )}
        </AlertDialogContent>
      </AlertDialog>
    </>
  );
}
