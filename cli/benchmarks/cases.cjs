module.exports = {
	harvest: [
		[
			"What do orchard teams record?",
			"README.md:2",
			"src/App.tsx:9",
			"src/service.ts:6",
		],
		[
			"How does the dashboard save a harvest via POST?",
			"src/App.tsx:6",
			"src/routes.ts:6",
			"src/service.ts:6",
		],
		[
			"How are harvests listed and loaded?",
			"src/App.tsx:4",
			"src/routes.ts:5",
			"src/service.ts:8",
		],
		["Where is invalid harvest weight rejected?", "src/service.ts:5"],
		[
			"Where are orchard and kg stored in the database?",
			"src/service.ts:3",
			"src/service.ts:6",
		],
	],
	loans: [
		["How are overdue loans listed?", "routes.ts:5", "service.ts:8"],
		[
			"Where does deleteLoan remove a loan by id?",
			"routes.ts:7",
			"service.ts:9",
		],
		["How are book and due fields validated?", "service.ts:5"],
		["How do we record loans?", "routes.ts:6", "service.ts:6"],
		["How is the loan table created?", "service.ts:3"],
	],
	forecast: [
		["Which features predict bike rentals?", "README.md:2", "train.py:8"],
		["How is prediction error measured?", "train.py:12"],
		["Where are missing values discarded?", "train.py:6"],
	],
	expenses: [
		["How are totals grouped by category?", "expenses.py:7"],
		["How is the JSON summary printed?", "expenses.py:10"],
	],
	heldout: [
		["How does filterShipments filter rows by city?", "index.py:4"],
		["Where are shipments returned as JSON?", "index.py:5"],
	],
	exercises: [],
};
