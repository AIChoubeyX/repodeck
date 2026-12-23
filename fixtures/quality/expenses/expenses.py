import csv, json, sys
def summarize_expenses(path):
    totals = {}
    with open(path) as handle:
        for row in csv.DictReader(handle):
            key = row['category']
            totals[key] = totals.get(key,0) + int(row['cents'])
    return totals
if __name__ == '__main__':
    json.dump(summarize_expenses(sys.argv[1]),sys.stdout)
