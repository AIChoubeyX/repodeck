from sklearn.model_selection import train_test_split
from sklearn.preprocessing import MinMaxScaler
from sklearn.pipeline import make_pipeline
from sklearn.linear_model import Ridge

def forecast(rows, temps):
    x, check, y, truth = train_test_split(rows, temps, shuffle=False)
    predictor = make_pipeline(MinMaxScaler(), Ridge(alpha=2))
    predictor.fit(x, y)
    return predictor.score(check, truth)

raise RuntimeError("Static parsing only")
