// A stand-in for sonner (a React toast library that needs a DOM): stores call
// `toast(...)` and tests read what was shown.

export interface ShownToast {
  kind: "info" | "error" | "success";
  message: string;
  options?: Record<string, unknown>;
}

export const toasts: ShownToast[] = [];

const show = (kind: ShownToast["kind"]) => (message: unknown, options?: Record<string, unknown>) => {
  toasts.push({kind, message: String(message), options});
  return toasts.length;
};

export const toast = Object.assign(show("info"), {
  error: show("error"),
  success: show("success"),
  message: show("info"),
  warning: show("info"),
  dismiss: () => undefined,
});

export const Toaster = () => null;
