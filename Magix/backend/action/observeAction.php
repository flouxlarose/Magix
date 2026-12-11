<?php
    require_once("action/CommonAction.php");

    class observeAction extends CommonAction {

        public function __construct() {
            parent::__construct(CommonAction::$VISIBILITY_MEMBER);
        }

        protected function executeAction() {
            $result = null;
            $username = trim($_POST["username"] ?? $_GET["username"] ?? "");

            if (!empty($_SESSION["key"]) && $username !== "") {
                $data = [];
                $data["key"] = $_SESSION["key"];
                $data["username"] = $username;

                $result = parent::callAPI("games/observe", $data);
            }

            return compact("result");
        }
    }
