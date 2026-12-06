"use client";

import { createContext, useContext } from "react";

export interface LoginStageControls {
  /** Sends one sonar shockwave from the 3D core. */
  pulse: () => void;
  /** 0 to 1: how far the visitor is through the form; the core spins up as it rises. */
  setCharge: (value: number) => void;
}

const NOOP: LoginStageControls = { pulse: () => undefined, setCharge: () => undefined };

export const LoginStageContext = createContext<LoginStageControls>(NOOP);

/** Forms rendered outside the 3D shell (tests, other pages) get harmless no-ops. */
export function useLoginStage(): LoginStageControls {
  return useContext(LoginStageContext);
}
