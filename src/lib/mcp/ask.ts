import {create} from "zustand";

// The one question an AI assistant's destructive request puts to the author
// (components/studio/AssistantAsk.tsx draws it): delete a file, remove a
// pack. Nothing destructive runs without a "yes" here; no answer within
// `askTimeoutMs` is a "no" (the assistant is told it timed out). A new
// question settles the one on screen as "no" first. With nothing on screen
// to ask (no window), the answer is "no".

export const askTimeoutMs = 120_000;

export interface AuthorQuestion {
  kind: "delete" | "removePack";
  /** The assistant asking (its client name). */
  client: string;
  /** The project-relative file or the pack id. */
  target: string;
  /** The assistant's one sentence of why (untrusted text, shown as text). */
  reason: string;
}

export type AuthorAnswer = "yes" | "no" | "timeout";

interface AskState {
  question: AuthorQuestion | null;
  answer: ((answer: AuthorAnswer) => void) | null;
}

export const useAssistantAsk = create<AskState>(() => ({question: null, answer: null}));

let surfaces = 0;

export function askSurfaceMounted(): () => void {
  surfaces += 1;
  return () => {
    surfaces -= 1;
    if (surfaces === 0) useAssistantAsk.getState().answer?.("no");
  };
}

export function askAuthor(question: AuthorQuestion, timeoutMs = askTimeoutMs): Promise<AuthorAnswer> {
  if (surfaces === 0) return Promise.resolve("no");
  useAssistantAsk.getState().answer?.("no");
  return new Promise((resolve) => {
    let timer: ReturnType<typeof setTimeout> | null = null;
    const answer = (value: AuthorAnswer) => {
      if (timer) clearTimeout(timer);
      if (useAssistantAsk.getState().answer === answer) useAssistantAsk.setState({question: null, answer: null});
      resolve(value);
    };
    timer = setTimeout(() => answer("timeout"), timeoutMs);
    useAssistantAsk.setState({question, answer});
  });
}
