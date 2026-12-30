import { useEffect, useRef, useState, type CSSProperties } from 'react';
import { CircleHelp, CornerRightDown, Download, X } from 'lucide-react';
import { createMenuController, Menu, MenuContent, MenuItem, MenuItemIcon } from '@ui-sdk/react/menu';
import type { UiLanguage } from '../i18n';
import { petCopy } from './copy';
import { DesktopHelp, installer, useInstaller } from './desktop-app';
import type { PetState } from './moods';
import { Pet } from './pet';
import { keep, recall } from './use-pet-state';

// How far it was put from the right and the lower edge. Undefined in its corner, which is different on a phone.
type Place = { right: number; bottom: number };
const placeKey = 'momo.pet.place';
function lastPlace(): Place | undefined {
  const [right, bottom] = (recall(placeKey) ?? '').split(' ').map(Number);
  return right! >= 0 && bottom! >= 0 ? { right: right!, bottom: bottom! } : undefined;
}

// The cat in the corner of the chat page (MOMO-US-608). The conversation is right there, so a press on the cat does not
// open it, as in the window on the desktop, but its menu.
export function PagePet({
  language,
  name,
  aside,
  hide,
  ...cat
}: {
  language: UiLanguage;
  name: string;
  state: PetState;
  ready: boolean;
  player?: HTMLAudioElement;
  // Something on the page has to be read, so the cat keeps out of its way.
  aside: boolean;
  hide: () => void;
}) {
  const text = petCopy[language];
  const corner = useRef<HTMLDivElement>(null);
  const [place, setPlace] = useState(lastPlace);
  useEffect(() => keep(placeKey, place ? `${place.right} ${place.bottom}` : ''), [place]);
  const [menu] = useState(() => createMenuController());
  const [open, setOpen] = useState(false);
  // When the press began that closed the menu. If that was on the cat, its release does not open the menu again.
  const closed = useRef<number>(undefined);
  function poke(at: number, keyboard = false) {
    if (at !== closed.current) void menu.open({ focus: keyboard ? 'first' : 'popup' });
  }
  const [help, setHelp] = useState(false);
  // A phone or a tablet cannot run the app.
  const [computer] = useState(() => !matchMedia('(hover: none) and (pointer: coarse)').matches);
  const offered = useInstaller(computer);
  function carry(left: number, top: number) {
    if (aside) return;
    const { clientWidth, clientHeight } = document.documentElement;
    const side = corner.current!.offsetWidth;
    const within = (value: number, room: number) => Math.round(Math.max(0, Math.min(value, room - side)));
    setPlace({
      right: within(clientWidth - left - side, clientWidth),
      bottom: within(clientHeight - top - side, clientHeight)
    });
  }
  return (
    <>
      <div
        ref={corner}
        className="pet-corner"
        data-moved={place && ''}
        data-aside={aside || undefined}
        style={place && ({ '--right': `${place.right}px`, '--bottom': `${place.bottom}px` } as CSSProperties)}
      >
        <Pet {...cat} open={open} label={text.menu(name)} poke={poke} carry={carry} />
      </div>
      <Menu
        controller={menu}
        onOpenChange={(next, details) => {
          if (!next) closed.current = details.event?.timeStamp;
          setOpen(next);
        }}
      >
        <MenuContent
          className="pet-menu"
          lang={language}
          aria-label={text.menu(name)}
          side="top"
          align="end"
          // There is room for its raised arms above its ears.
          sideOffset={-14}
          collisionPadding={12}
          anchor=".pet-corner"
          finalFocus=".pet-corner .pet"
        >
          {computer && offered && (
            <MenuItem render={<a href={installer} download />}>
              <MenuItemIcon>
                <Download size={16} />
              </MenuItemIcon>
              {text.desktop.download}
            </MenuItem>
          )}
          {computer && (
            <MenuItem onSelect={() => setHelp(true)}>
              <MenuItemIcon>
                <CircleHelp size={16} />
              </MenuItemIcon>
              {text.desktop.help}
            </MenuItem>
          )}
          {place && (
            <MenuItem onSelect={() => setPlace(undefined)}>
              <MenuItemIcon>
                <CornerRightDown size={16} />
              </MenuItemIcon>
              {text.corner}
            </MenuItem>
          )}
          <MenuItem onSelect={hide}>
            <MenuItemIcon>
              <X size={16} />
            </MenuItemIcon>
            {text.hide}
          </MenuItem>
        </MenuContent>
      </Menu>
      {help && <DesktopHelp language={language} offered={offered} close={() => setHelp(false)} />}
    </>
  );
}
