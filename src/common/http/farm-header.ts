/**
 * The X-Farm-Id request header, as documented on every farm-scoped
 * controller (`@ApiHeader(FARM_HEADER)`). Members in one farm may leave it
 * out; members in several must send it (400 PICK_FARM otherwise). Worker
 * logins are tied to one farm, so it is ignored for them unless it names
 * another farm (403).
 */
export const FARM_HEADER = {
  name: 'X-Farm-Id',
  required: false,
  description:
    'Members: the farm this request is for. Required when you are in more than one farm (400 PICK_FARM otherwise). Ignored for workers.',
};
