import sys,csv,json
def filter_shipments(path,city):
    with open(path) as stream:
        return [row for row in csv.DictReader(stream) if row['city']==city]
json.dump(filter_shipments(*sys.argv[1:]),sys.stdout)
