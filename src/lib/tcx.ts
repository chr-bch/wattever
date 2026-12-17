import { laps, type Ride, type Sample } from './ride.ts';

const escapeXml = (s: string) =>
  s
    .replace(/[\u0000-\u0008\u000b\u000c\u000e-\u001f]/g, '')
    .replace(/[<>&"']/g, (c) => `&#${c.charCodeAt(0)};`);

function trackpoint(s: Sample): string {
  const cadence =
    s.cadence === null ? '' : `<Cadence>${Math.min(254, Math.round(s.cadence))}</Cadence>`;
  return (
    `<Trackpoint><Time>${s.time}</Time><DistanceMeters>${s.distance.toFixed(2)}</DistanceMeters>${cadence}` +
    `<Extensions><TPX xmlns="http://www.garmin.com/xmlschemas/ActivityExtension/v2">` +
    `<Speed>${s.speed.toFixed(3)}</Speed><Watts>${Math.max(0, Math.round(s.power))}</Watts></TPX></Extensions></Trackpoint>`
  );
}

/** Splits at pauses so they appear as gaps in the file. */
function tracks(samples: Sample[]): string {
  const parts: Sample[][] = [];
  for (const s of samples) {
    const prev = parts.at(-1)?.at(-1);
    if (prev && Date.parse(s.time) - Date.parse(prev.time) < 2000) parts.at(-1)!.push(s);
    else parts.push([s]);
  }
  return parts.map((p) => `<Track>\n${p.map(trackpoint).join('\n')}\n</Track>`).join('\n');
}

export function toTcx(ride: Ride): string {
  const body = laps(ride.samples)
    .map((lap) => {
      // Rule of thumb: at around 24% efficiency, 1 kJ of work equals about 1 kcal.
      const kcal = Math.round((lap.avgPower * lap.seconds) / 1000);
      const maxSpeed = lap.samples.reduce((m, s) => Math.max(m, s.speed), 0);
      return `<Lap StartTime="${lap.samples[0]!.time}">
<TotalTimeSeconds>${lap.seconds}</TotalTimeSeconds>
<DistanceMeters>${lap.distance.toFixed(2)}</DistanceMeters>
<MaximumSpeed>${maxSpeed.toFixed(3)}</MaximumSpeed>
<Calories>${kcal}</Calories>
<Intensity>Active</Intensity>
<TriggerMethod>Manual</TriggerMethod>
${tracks(lap.samples)}
</Lap>`;
    })
    .join('\n');
  const notes = escapeXml(ride.workout.name + (ride.simulated ? ' (Simulation)' : ''));
  return `<?xml version="1.0" encoding="UTF-8"?>
<TrainingCenterDatabase xmlns="http://www.garmin.com/xmlschemas/TrainingCenterDatabase/v2">
<Activities>
<Activity Sport="Biking">
<Id>${ride.samples[0]?.time ?? ride.startedAt}</Id>
${body}
<Notes>${notes}</Notes>
</Activity>
</Activities>
</TrainingCenterDatabase>
`;
}
