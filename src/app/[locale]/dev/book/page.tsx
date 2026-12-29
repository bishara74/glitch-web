import type { Metadata } from "next";
import type { ReactNode } from "react";
import { BookScreen } from "@/features/booking/BookScreen";
import { closedOnLiveSite, isLiveSite } from "../closedOnLiveSite";
import { sampleOptions, sampleSnapshot, sampleTime } from "./sample";
import { SampleBooking } from "./SampleBooking";

export function generateMetadata(): Metadata {
  return isLiveSite() ? {} : { title: "GLITCH booking sample" };
}

type Address = Record<string, string | string[] | undefined>;

/**
 * The booking page with the sample data of the approved pictures and no database, as in
 * /ar/dev/book?d=pc&t=vip&s=20,21,22. ?off=1, ?stale=3 and ?booked=01,02 show other states, and
 * ?desk=1 the desktop pictures' times. Book sends nothing: ?answer=station_taken&named=pc-21 and the
 * like say what it gets back. For a connection that drops: ?answer=lost or hang with &find=found or
 * none, ?answer=sent&reach=0, and ?answer=wire, which really goes over the network.
 */
export default function BookSamplePage({ searchParams }: { searchParams: Promise<Address> }) {
  closedOnLiveSite();
  return (
    <BookScreen content={(heading) => <Sample heading={heading} searchParams={searchParams} />} />
  );
}

async function Sample(props: { heading: ReactNode; searchParams: Promise<Address> }) {
  const options = sampleOptions.parse(await props.searchParams);
  return (
    <SampleBooking
      answer={options.answer}
      named={options.named}
      finds={options.find}
      isCutOff={options.reach === "0"}
      snapshot={sampleSnapshot(options)}
      now={sampleTime(options.desk)}
      isStale={options.stale > 0}
      staleMinutes={options.stale}
      isOffline={false}
      heading={props.heading}
    />
  );
}
