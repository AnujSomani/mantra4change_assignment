import { createContext, useContext, useState, type ReactNode } from "react";

const Mode = createContext({
  enabled: false,
  setEnabled: (_value: boolean) => {},
});

export function ReportModeProvider({ children }: { children: ReactNode }) {
  const [enabled, setEnabled] = useState(false);
  return (
    <Mode.Provider value={{ enabled, setEnabled }}>{children}</Mode.Provider>
  );
}
export function useReportMode() {
  return useContext(Mode);
}

export function ReportModeToggle({ available }: { available?: boolean }) {
  const { enabled, setEnabled } = useReportMode();
  return (
    <label
      className="mode-badge"
      title={
        available
          ? "Optional Gemini report generation"
          : "Deterministic reporting is active"
      }
    >
      <input
        type="checkbox"
        checked={Boolean(available && enabled)}
        disabled={!available}
        onChange={(event) => setEnabled(event.target.checked)}
      />{" "}
      Use Gemini for grant reports
    </label>
  );
}
