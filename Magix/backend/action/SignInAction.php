<?php
    require_once("action/CommonAction.php");

    class SignInAction extends CommonAction {

        public function __construct() {
            parent::__construct(CommonAction::$VISIBILITY_PUBLIC);
        }

        protected function executeAction() {
            $data = [];
            $data["username"] = $_POST["username"];
            $data["password"] = $_POST["password"];

            $result = parent::callAPI("signin", $data);

            if (is_object($result) && isset($result->key)) {    // verifie si result est un objet et si la key est dans le json result
                // Pour voir les informations retournées : var_dump($result);exit;
                $_SESSION["key"] = $result->key;
                $_SESSION["username"] = $_POST["username"];
                $_SESSION["visibility"] = self::$VISIBILITY_MEMBER;
                $result = "OK";
            }

            return compact("result");
        }
    }