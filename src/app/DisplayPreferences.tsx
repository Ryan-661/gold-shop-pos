import { createContext, useContext, useState, type ReactNode } from "react";
import { readGramsPreference, writeGramsPreference } from "./displayPreference";

interface DisplayPreferences {
  readonly showPhysicalGrams: boolean;
  readonly setShowPhysicalGrams: (enabled: boolean) => void;
}

const DisplayPreferencesContext = createContext<DisplayPreferences | undefined>(
  undefined,
);

export function DisplayPreferencesProvider({
  children,
}: {
  readonly children: ReactNode;
}) {
  const [showPhysicalGrams, setEnabled] = useState(readGramsPreference);
  function setShowPhysicalGrams(enabled: boolean) {
    setEnabled(enabled);
    writeGramsPreference(enabled);
  }
  return (
    <DisplayPreferencesContext.Provider
      value={{ showPhysicalGrams, setShowPhysicalGrams }}
    >
      {children}
    </DisplayPreferencesContext.Provider>
  );
}

export function useDisplayPreferences(): DisplayPreferences {
  const preferences = useContext(DisplayPreferencesContext);
  if (!preferences) {
    return {
      showPhysicalGrams: readGramsPreference(),
      setShowPhysicalGrams: writeGramsPreference,
    };
  }
  return preferences;
}
