// Colour profiles for the embedded terminals, in the spirit of Terminal.app's profiles.
// Plain data shared by the helper (default id) and the renderer (xterm themes + picker).

export interface TerminalProfile {
  id: string
  name: string
  /** null = transparent: the pane's own surface shows through */
  background: string | null
  foreground: string
  cursor: string
  selection: string
  /** black, red, green, yellow, blue, magenta, cyan, white, then the bright eight */
  ansi: [string, string, string, string, string, string, string, string, string, string, string, string, string, string, string, string]
}

export const DEFAULT_TERMINAL_PROFILE = 'corral'

// Terminal.app's stock ANSI palette, shared by its classic profiles.
const APPLE_ANSI: TerminalProfile['ansi'] = [
  '#000000', '#990000', '#00a600', '#999900', '#0000b2', '#b200b2', '#00a6b2', '#bfbfbf',
  '#666666', '#e50000', '#00d900', '#e5e500', '#0000ff', '#e500e5', '#00e5e5', '#e5e5e5'
]

export const TERMINAL_PROFILES: TerminalProfile[] = [
  {
    id: 'corral',
    name: 'Corral',
    background: null,
    foreground: '#d9dbe0',
    cursor: '#ecedef',
    selection: '#3768f055',
    ansi: [
      '#1c1f25', '#f26d6d', '#46d18a', '#f5b23d', '#5b8cff', '#b794ff', '#5cc8e8', '#d9dbe0',
      '#5c626c', '#ff8a8a', '#6ee3a5', '#ffc966', '#8fb0ff', '#cdb4ff', '#8adcf2', '#ecedef'
    ]
  },
  { id: 'basic', name: 'Basic', background: '#ffffff', foreground: '#000000', cursor: '#7f7f7f', selection: '#a4c9ff', ansi: APPLE_ANSI },
  { id: 'pro', name: 'Pro', background: '#000000', foreground: '#f2f2f2', cursor: '#4d4d4d', selection: '#414141', ansi: APPLE_ANSI },
  { id: 'homebrew', name: 'Homebrew', background: '#000000', foreground: '#28fe14', cursor: '#38fe27', selection: '#083905', ansi: APPLE_ANSI },
  { id: 'ocean', name: 'Ocean', background: '#224fbc', foreground: '#ffffff', cursor: '#7f7f7f', selection: '#216dff', ansi: APPLE_ANSI },
  { id: 'grass', name: 'Grass', background: '#13773d', foreground: '#fff0a5', cursor: '#8c2800', selection: '#b64926', ansi: APPLE_ANSI },
  { id: 'man-page', name: 'Man Page', background: '#fef49c', foreground: '#000000', cursor: '#7f7f7f', selection: '#a4c9cd', ansi: APPLE_ANSI },
  { id: 'novel', name: 'Novel', background: '#dfdbc3', foreground: '#3b2322', cursor: '#73635a', selection: '#a4a390', ansi: APPLE_ANSI },
  { id: 'red-sands', name: 'Red Sands', background: '#7a251e', foreground: '#d7c9a7', cursor: '#ffffff', selection: '#a64c1a', ansi: APPLE_ANSI },
  {
    id: 'solarized-dark',
    name: 'Solarized Dark',
    background: '#002b36',
    foreground: '#839496',
    cursor: '#93a1a1',
    selection: '#073642',
    ansi: [
      '#073642', '#dc322f', '#859900', '#b58900', '#268bd2', '#d33682', '#2aa198', '#eee8d5',
      '#586e75', '#cb4b16', '#859900', '#b58900', '#268bd2', '#6c71c4', '#2aa198', '#fdf6e3'
    ]
  },
  {
    id: 'solarized-light',
    name: 'Solarized Light',
    background: '#fdf6e3',
    foreground: '#657b83',
    cursor: '#586e75',
    selection: '#eee8d5',
    ansi: [
      '#073642', '#dc322f', '#859900', '#b58900', '#268bd2', '#d33682', '#2aa198', '#eee8d5',
      '#586e75', '#cb4b16', '#859900', '#b58900', '#268bd2', '#6c71c4', '#2aa198', '#fdf6e3'
    ]
  },
  {
    id: 'dracula',
    name: 'Dracula',
    background: '#282a36',
    foreground: '#f8f8f2',
    cursor: '#f8f8f2',
    selection: '#44475a',
    ansi: [
      '#21222c', '#ff5555', '#50fa7b', '#f1fa8c', '#bd93f9', '#ff79c6', '#8be9fd', '#f8f8f2',
      '#6272a4', '#ff6e6e', '#69ff94', '#ffffa5', '#d6acff', '#ff92df', '#a4ffff', '#ffffff'
    ]
  },
  {
    id: 'nord',
    name: 'Nord',
    background: '#2e3440',
    foreground: '#d8dee9',
    cursor: '#d8dee9',
    selection: '#434c5e',
    ansi: [
      '#3b4252', '#bf616a', '#a3be8c', '#ebcb8b', '#81a1c1', '#b48ead', '#88c0d0', '#e5e9f0',
      '#4c566a', '#bf616a', '#a3be8c', '#ebcb8b', '#81a1c1', '#b48ead', '#8fbcbb', '#eceff4'
    ]
  },
  {
    id: 'gruvbox-dark',
    name: 'Gruvbox Dark',
    background: '#282828',
    foreground: '#ebdbb2',
    cursor: '#ebdbb2',
    selection: '#504945',
    ansi: [
      '#282828', '#cc241d', '#98971a', '#d79921', '#458588', '#b16286', '#689d6a', '#a89984',
      '#928374', '#fb4934', '#b8bb26', '#fabd2f', '#83a598', '#d3869b', '#8ec07c', '#ebdbb2'
    ]
  },
  {
    id: 'tokyo-night',
    name: 'Tokyo Night',
    background: '#1a1b26',
    foreground: '#c0caf5',
    cursor: '#c0caf5',
    selection: '#33467c',
    ansi: [
      '#15161e', '#f7768e', '#9ece6a', '#e0af68', '#7aa2f7', '#bb9af7', '#7dcfff', '#a9b1d6',
      '#414868', '#f7768e', '#9ece6a', '#e0af68', '#7aa2f7', '#bb9af7', '#7dcfff', '#c0caf5'
    ]
  },
  {
    id: 'one-dark',
    name: 'One Dark',
    background: '#282c34',
    foreground: '#abb2bf',
    cursor: '#528bff',
    selection: '#3e4451',
    ansi: [
      '#282c34', '#e06c75', '#98c379', '#e5c07b', '#61afef', '#c678dd', '#56b6c2', '#abb2bf',
      '#5c6370', '#e06c75', '#98c379', '#e5c07b', '#61afef', '#c678dd', '#56b6c2', '#ffffff'
    ]
  }
]

/** Unknown or missing ids (older stores, removed profiles) fall back to the default. */
export function terminalProfile(id: string | null | undefined): TerminalProfile {
  return TERMINAL_PROFILES.find((p) => p.id === id) ?? TERMINAL_PROFILES[0]
}
