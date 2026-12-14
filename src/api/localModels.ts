/**
 * The local-models wire (crew `GET/PUT /local-models`, core#2204), spelled here until studio's api-types pin carries
 * it (the `LocalSettings` precedent in AdvancedSettings.tsx). A key is a reference, never a value.
 */
export type LocalModelSeat = 'opencode' | 'pi' | 'codex' | 'claude';

/** A wire a server speaks; each helper needs one of them (crew `LOCAL_SEAT_WIRE`). */
export type LocalModelWire = 'chat' | 'responses' | 'messages';
export const LOCAL_SEAT_WIRE: Record<LocalModelSeat, LocalModelWire> = { opencode: 'chat', pi: 'chat', codex: 'responses', claude: 'messages' };
export const LOCAL_WIRE_LABEL: Record<LocalModelWire, string> = { chat: 'chat completions', responses: 'Responses', messages: 'Messages' };

export interface LocalModelBackend {
  name: string;
  baseUrl: string;
  models: string[];
  key?: { ref: string; set?: boolean };
  seats: LocalModelSeat[];
  wires: LocalModelWire[];
}

export interface LocalModelsView {
  backends: LocalModelBackend[];
  defaults: Partial<Record<LocalModelSeat, string>>;
  seats: LocalModelSeat[];
  wires: string[];
  /** The host environment already sets WICKED_LOCAL_MODELS_FILE: it wins and writes answer 409. */
  pinned: { env: string; value: string } | null;
  secretStore: boolean;
}

export interface LocalModelsBody {
  backends: Array<{ name: string; baseUrl: string; models: string[]; key?: { ref: string }; seats: LocalModelSeat[]; wires?: LocalModelWire[] }>;
  defaults: Partial<Record<LocalModelSeat, string>>;
}

export interface LocalModelProbe {
  ok: boolean;
  reach: 'reached' | 'unreachable' | 'untestable';
  status: number | null;
  latencyMs: number | null;
  models: string[];
  wires: string[];
  error: string | null;
}

/** The helper names a person sees (never the CLI keys). */
export const LOCAL_SEAT_LABEL: Record<LocalModelSeat, string> = { opencode: 'OpenCode', pi: 'Pi', codex: 'Codex', claude: 'Claude' };
