export interface PresetSong {
  id: string;
  videoId: string;
  title: string;
  artist: string;
  bpm: number;
  color: string;
  accentColor: string;
}

export const PRESET_SONGS: PresetSong[] = [
  {
    id: "night-dancer",
    videoId: "2GJfWMYCWY0",
    title: "NIGHT DANCER",
    artist: "imase",
    bpm: 130,
    color: "#ff5fa2",
    accentColor: "#0ea5e9",
  },
  {
    id: "magnetic",
    videoId: "b4iVv91Z6lY",
    title: "Magnetic",
    artist: "ILLIT",
    bpm: 120,
    color: "#f472b6",
    accentColor: "#ec4899",
  },
  {
    id: "supernova",
    videoId: "phuiiNCxRMg",
    title: "Supernova",
    artist: "aespa",
    bpm: 128,
    color: "#a855f7",
    accentColor: "#9333ea",
  },
];
