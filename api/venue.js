import { getQueryParam, json, requireMethod } from "./_shared.js";
import { VENUE_METADATA, getVenueById } from "./_venues.js";

export default function handler(req, res) {
  if (!requireMethod(req, res, "GET")) return;
  const venueId = getQueryParam(req, "venueId");

  if (venueId !== null) {
    const venue = getVenueById(venueId);
    if (!venue) {
      json(res, 400, { error: "invalid_venue_id" });
      return;
    }
    json(res, 200, { venue });
    return;
  }

  json(res, 200, { venues: VENUE_METADATA });
}
