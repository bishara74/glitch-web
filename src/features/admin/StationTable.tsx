"use client";

import { useState } from "react";
import { Button } from "@/ui/Button";
import { CutCard } from "@/ui/CutCard";
import {
  choicesFor,
  linkedDevice,
  linkStatus,
  unlinkedDevices,
  type AdminDevice,
  type AdminStation,
} from "./inventory";
import { StationEditor, type EditorLabels } from "./StationEditor";

export type StationRow = {
  station: AdminStation;
  zoneName: string;
  block: string;
  editLabel: string;
  confirmTitle: string;
  confirmBody: string;
};

type Props = {
  rows: StationRow[];
  devices: AdminDevice[];
  owner: boolean;
  labels: {
    station: string;
    zone: string;
    device: string;
    status: string;
    blocks: string;
    edit: string;
    linked: string;
    unlinked: string;
    missing: string;
    inactive: string;
    active: string;
    readOnly: string;
    empty: string;
    unlinkedStations: string;
  };
  editorLabels: EditorLabels;
};

export function StationTable({ rows, devices, owner, labels, editorLabels }: Props) {
  const [editing, setEditing] = useState<string | null>(null);
  const row = rows.find(({ station }) => station.id === editing);
  const unlinked = unlinkedDevices(
    rows.map(({ station }) => station),
    devices,
  );
  const missing = rows.filter(({ station }) => linkStatus(station, devices) !== "linked");
  return (
    <>
      {missing.length > 0 && (
        <CutCard className="grid gap-2 border-s-2 border-danger">
          <h2 className="type-title">{labels.unlinkedStations}</h2>
          <p className="flex flex-wrap gap-x-3 gap-y-1 type-number">
            {missing.map(({ station }) => (
              <bdi key={station.id}>{station.label}</bdi>
            ))}
          </p>
        </CutCard>
      )}
      {!owner && <p className="type-note text-ink-muted">{labels.readOnly}</p>}
      <CutCard className="p-2 lg:p-4">
        {rows.length === 0 ? (
          <p>{labels.empty}</p>
        ) : (
          <div
            className="md:max-h-[65dvh] md:overflow-auto"
            tabIndex={0}
            role="region"
            aria-label={labels.station}
          >
            <table className="w-full border-separate border-spacing-0 text-start max-md:block md:min-w-145">
              <thead className="sticky top-0 z-10 bg-surface-raised type-label max-md:sr-only">
                <tr className="*:p-3 *:text-start">
                  <th scope="col">{labels.station}</th>
                  <th scope="col">{labels.zone}</th>
                  <th scope="col">{labels.device}</th>
                  <th scope="col">{labels.status}</th>
                  <th scope="col">{labels.blocks}</th>
                  {owner && <th scope="col">{labels.edit}</th>}
                </tr>
              </thead>
              <tbody className="max-md:block">
                {rows.map(({ station, zoneName, block, editLabel }) => {
                  const device = linkedDevice(station, devices);
                  const status = linkStatus(station, devices);
                  return (
                    <tr
                      key={station.id}
                      className="min-h-12 *:px-3 *:py-1.5 max-md:grid max-md:grid-cols-2 max-md:border-b max-md:border-line max-md:py-2 md:*:border-b md:*:border-line-quiet"
                    >
                      <th scope="row" className="type-number text-start">
                        <bdi>{station.label}</bdi>
                      </th>
                      <td>{zoneName}</td>
                      <td className="max-w-45 break-words">
                        <span className="block type-helper text-ink-muted md:hidden">
                          {labels.device}
                        </span>
                        {device ? <bdi>{device.name}</bdi> : labels[status]}
                      </td>
                      <td className="text-ink-muted">
                        <span className="block type-helper md:hidden">{labels.status}</span>
                        {station.active ? labels.active : labels.inactive}
                      </td>
                      <td>
                        <span className="block type-helper text-ink-muted md:hidden">
                          {labels.blocks}
                        </span>
                        {block}
                      </td>
                      {owner && (
                        <td>
                          <Button
                            kind="quiet"
                            className="min-w-11"
                            aria-label={editLabel}
                            onClick={() => setEditing(station.id)}
                          >
                            {labels.edit}
                          </Button>
                        </td>
                      )}
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        )}
      </CutCard>
      {owner && row && (
        <StationEditor
          key={row.station.id}
          station={row.station}
          choices={choicesFor(row.station, unlinked)}
          linked={linkedDevice(row.station, devices)}
          title={row.editLabel}
          confirmTitle={row.confirmTitle}
          confirmBody={row.confirmBody}
          labels={editorLabels}
          onClose={() => setEditing(null)}
        />
      )}
    </>
  );
}
