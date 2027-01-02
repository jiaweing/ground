import { useEffect, useState } from "react";

/** The time, read again every `every` ms, for a text that counts or ages. */
export const useNow = (every: number): number => {
	const [now, setNow] = useState(() => Date.now());
	useEffect(() => {
		const timer = setInterval(() => setNow(Date.now()), every);
		return () => clearInterval(timer);
	}, [every]);
	return now;
};
