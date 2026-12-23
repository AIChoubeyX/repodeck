import pandas as pd
from sklearn.model_selection import train_test_split
from sklearn.linear_model import LinearRegression
from sklearn.metrics import mean_squared_error
def predict_bike_rentals(path):
    data = pd.read_csv(path).dropna()
    train, test = train_test_split(data, random_state=21)
    cols = ['temperature','rainfall']
    model = LinearRegression()
    model.fit(train[cols], train.rentals)
    predictions = model.predict(test[cols])
    return mean_squared_error(test.rentals, predictions)
if __name__ == "__main__":
    print(predict_bike_rentals('rides.csv'))
