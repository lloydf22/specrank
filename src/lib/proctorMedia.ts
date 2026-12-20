/**
 * Holds the candidate's camera and screen MediaStreams across client-side navigation from the lobby to
 * the assessment screen. Module state survives `router.push` but NOT a full reload; after a reload the
 * screen page sends the candidate back to the lobby to re-grant access (browsers require a user gesture).
 */
export interface ProctorMedia {
  camera: MediaStream;
  screen: MediaStream;
}

let media: ProctorMedia | null = null;

export const setProctorMedia = (m: ProctorMedia) => {
  media = m;
};

export const getProctorMedia = () => media;

export function clearProctorMedia() {
  media?.camera.getTracks().forEach((t) => t.stop());
  media?.screen.getTracks().forEach((t) => t.stop());
  media = null;
}
