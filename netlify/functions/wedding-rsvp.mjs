import { getStore } from "../wedding/blobs.mjs";
import { serveWedding } from "../wedding/service.mjs";

export default async function wedding(request) {
  return serveWedding(request, () => getStore({ name: "wedding-rsvps-2027", consistency: "strong" }));
}

export const config = {
  path: ["/wedding/api/rsvp", "/wedding/api/admin/responses", "/wedding/api/admin/import"],
};
