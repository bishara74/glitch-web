import { toUtcText } from "../center-time";
import { invalid } from "../errors";
import { fakeIds } from "../seed";
import { endSessions, startSession } from "../state";
import { alsoInSpec, define } from "./define";

export const deviceEndpoints = {
  ...define("machines/get-all", (_input, { state, now }) => ({
    Machines: state.machines.map((machine) =>
      alsoInSpec(
        {
          Uuid: machine.uuid,
          Name: machine.name,
          GroupUuid: fakeIds.pcGroup(machine.group),
          State: machine.state,
          LastUpdate: toUtcText(now),
          LastStateUpdate: toUtcText(machine.changedAt),
          UserUuid: machine.userUuid,
          HasGuest: machine.hasGuest,
          IsLocked: false,
          LockedByAdmin: false,
          LockedByPlayer: false,
        },
        {
          MacAddress: "00:00:5E:00:53:00",
          TestMachine: false,
          FakeMachine: true,
          OpenedWindows: [],
          DesiredVersion: "0.0.0",
          CurrentVersion: "0.0.0",
          AdminLockMessage: "",
          ScheduledLockMessage: "",
        },
      ),
    ),
  })),

  ...define("consoles/get-all", (_input, { state }) => ({
    Devices: state.consoles.map((device) => ({
      Uuid: device.uuid,
      Name: device.name,
      Type: device.type,
      GroupUuid: null,
      Deleted: device.deleted,
      Users: device.users,
      Guests: device.guests,
    })),
  })),

  // GUESS (S4): a second login and a logout of someone not there are refused.
  ...define("consoles/user-action", (input, { state, now }) => {
    const device = state.consoles.find(
      ({ uuid, name, deleted }) =>
        !deleted && (input.DeviceUuid ? uuid === input.DeviceUuid : name === input.DeviceName),
    );
    if (!device) throw invalid("DeviceUuid", "The console was not found");
    const user = state.users.find(({ uuid }) => uuid === input.UserUuid);
    if (!user) throw invalid("UserUuid", "The user was not found");

    const isOn = device.users.includes(user.uuid);
    const place = { machineUuid: null, deviceUuid: device.uuid };
    if (input.Action === "Login") {
      if (isOn) throw invalid("UserUuid", "The user is already logged in to this console");
      device.users = [...device.users, user.uuid];
      startSession(state, user.uuid, place, now);
    } else {
      if (!isOn) throw invalid("UserUuid", "The user is not logged in to this console");
      device.users = device.users.filter((uuid) => uuid !== user.uuid);
      endSessions(state, place, now, user.uuid);
    }
    return undefined;
  }),
};
