import type { DayRoster, Squad } from "@/lib/types";

interface Props {
  roster: DayRoster;
  dateLabel: string;
}

const SQUAD_COLORS = ["export-squad-a", "export-squad-b", "export-squad-c"];

function ExportSquad({
  squad,
  colorClass,
}: {
  squad: Squad;
  colorClass: string;
}) {
  return (
    <section className={`export-squad ${colorClass}`}>
      <div className="export-squad-label">
        {squad.label} {squad.position}
      </div>
      <div className="export-squad-rows">
        {squad.slots.map((slot, index) => (
          <div className="export-slot-row" key={index}>
            <span className="export-slot-occ">{slot.occupation || "—"}</span>
            <span className={`export-slot-name${slot.name ? "" : " is-empty"}`}>
              {slot.name || "空席"}
            </span>
            <span className={`export-mark${slot.isCaptain ? " is-checked" : ""}`}>
              <span aria-hidden="true">{slot.isCaptain ? "✓" : "□"}</span> 队长
            </span>
            <span
              className={`export-mark${slot.isUpperTower ? " is-checked" : ""}`}
            >
              <span aria-hidden="true">{slot.isUpperTower ? "✓" : "□"}</span> 上人墙
            </span>
          </div>
        ))}
      </div>
    </section>
  );
}

export default function RosterExportCard({ roster, dateLabel }: Props) {
  return (
    <div className="roster-export-card">
      <header className="export-card-header">
        <h2>出战名单</h2>
        <p>{dateLabel}</p>
      </header>
      <div className="export-card-grid">
        <div>
          <h3 className="export-side-title export-offense-title">进攻</h3>
          {roster.offense.map((squad, index) => (
            <ExportSquad
              key={squad.id}
              squad={squad}
              colorClass={SQUAD_COLORS[index] ?? "export-squad-c"}
            />
          ))}
        </div>
        <div>
          <h3 className="export-side-title export-defense-title">防守</h3>
          {roster.defense.map((squad, index) => (
            <ExportSquad
              key={squad.id}
              squad={squad}
              colorClass={SQUAD_COLORS[index] ?? "export-squad-c"}
            />
          ))}
        </div>
      </div>
    </div>
  );
}
