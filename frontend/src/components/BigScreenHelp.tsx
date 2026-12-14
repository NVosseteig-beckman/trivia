import { motion } from "motion/react";
import { CopyRegular, DesktopRegular, DismissRegular, OpenRegular, ShareRegular } from "@fluentui/react-icons";
import { prettyHost } from "../lib/meta";

/** On a phone, the big screen can't just pop open in another window: explain how to put it on the projector instead. */
export function BigScreenHelp({ code, onClose, onCopy }: { code: string; onClose: () => void; onCopy: (text: string, what: string) => void }) {
  const url = `${location.origin}/display/${code}`;
  const canShare = typeof navigator !== "undefined" && !!navigator.share;
  return (
    <motion.div className="sheet-backdrop" onClick={onClose} initial={{ opacity: 0 }} animate={{ opacity: 1 }} exit={{ opacity: 0 }}>
      <motion.div className="sheet big-help" onClick={(e) => e.stopPropagation()} role="dialog" aria-label="Put the game on the big screen"
        initial={{ y: 60, opacity: 0 }} animate={{ y: 0, opacity: 1 }} exit={{ y: 60, opacity: 0 }} transition={{ type: "spring", stiffness: 420, damping: 36 }}>
        <div className="sheet-head">
          <h2><DesktopRegular /> Put it on the big screen</h2>
          <button className="btn btn-ghost btn-icon" onClick={onClose} aria-label="Close"><DismissRegular /></button>
        </div>
        <div className="big-help-body">
          <p>This phone is your <b>remote control</b>. The big screen is a separate page for everyone to watch.</p>
          <ol className="big-help-steps">
            <li>On the computer or TV connected to the projector, open:
              <div className="big-help-url">{prettyHost()}/display/<b>{code}</b></div>
              <div className="big-help-btns">
                <button className="btn btn-ghost btn-sm" onClick={() => onCopy(url, "Big-screen link")}><CopyRegular /> Copy link</button>
                {canShare && (
                  <button className="btn btn-ghost btn-sm" onClick={() => navigator.share({ title: `Trivia ${code}: big screen`, url }).catch(() => {})}>
                    <ShareRegular /> Send to my computer
                  </button>
                )}
              </div>
            </li>
            <li>Press <kbd>F</kbd> there for full screen.</li>
            <li>Run the game from here: everything on this phone stays private (turn on <b>Presenter mode</b> from the menu if people can see it).</li>
          </ol>
          <p className="muted small">No projector? You can still play: players join at <b>{prettyHost()}</b> with code <b>{code}</b>.
            You'll find this again under <b>Big screen</b> in the menu.</p>
        </div>
        <div className="big-help-foot">
          <a className="btn btn-ghost" href={url} target="_blank" rel="noreferrer"><OpenRegular /> Open on this phone</a>
          <button className="btn btn-primary" onClick={onClose}>Got it</button>
        </div>
      </motion.div>
    </motion.div>
  );
}
