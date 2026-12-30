import { GroundApp } from "@/components/ground-app";
import { GuidePreview } from "@/components/guide-preview";
import { TestProblem } from "@/components/problem-watch";

export default function Home() {
	return (
		<>
			<GroundApp />
			<GuidePreview />
			<TestProblem />
		</>
	);
}
