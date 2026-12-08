import { Familjen_Grotesk, Martian_Mono } from "next/font/google";

// Display + text: a grotesk with some bite. Data voice: a wide instrument mono for readouts.
export const sans = Familjen_Grotesk({ subsets: ["latin"], variable: "--font-sans", display: "swap" });
export const mono = Martian_Mono({ subsets: ["latin"], variable: "--font-mono", display: "swap" });
