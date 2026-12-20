from sklearn.datasets import load_iris
from sklearn.model_selection import train_test_split
from sklearn.pipeline import make_pipeline
from sklearn.preprocessing import StandardScaler
from sklearn.linear_model import LogisticRegression
import streamlit as st

X, y = load_iris(return_X_y=True)
train, test, labels, expected = train_test_split(X,y,test_size=0.2,random_state=17,stratify=y)
model = make_pipeline(StandardScaler(),LogisticRegression(max_iter=300))
model.fit(train,labels)
st.title("Iris evaluation")
st.write("Accuracy",model.score(test,expected))
