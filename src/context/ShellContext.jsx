import { createContext, useContext } from 'react';

/** Layout state shared with pages: Focus Mode (internal, not browser fullscreen) and the sidebar rail. */
export const ShellContext = createContext({ focus: false, collapsed: false, toggleFocus: () => {}, setFocus: () => {} });
export const useShell = () => useContext(ShellContext);
